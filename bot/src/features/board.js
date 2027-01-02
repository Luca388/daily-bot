import { api, later, nameOf, say } from "../discord.js";
import { barStrip, weekChart } from "../chart.js";
import { paint } from "../face.js";
import { crc32 } from "../png.js";
import { addDays, board, kst, MAX_CARDS, percent, periods, presence, receipt, sortBoard } from "../logic.js";

export const commands = [
  { name: "현황판", description: "오늘 공부 현황판을 새로 올려요", default_member_permissions: "32" },
];

export const onCommand = {
  async 현황판(it, env) {
    await postBoard(env, kst().day);
    return say("오늘 현황판을 올렸어요.");
  },
};

export const onButton = { join: myRecord };

const ROLE = "스터디원"; // 참여한 사람에게 줄 역할 이름. 서버에 없으면 그냥 넘어간다.
let found; // 찾은 역할. 명령어마다 디스코드에 묻지 않게 10분 동안 기억한다.

export async function studyRole(env) {
  if (found?.until > Date.now()) return found.role;
  const role = (await api(env, "GET", `/guilds/${env.GUILD_ID}/roles`)).find((r) => r.name === ROLE);
  found = role && { role, until: Date.now() + 600_000 };
  return role;
}
export const forgetRole = () => { found = undefined; };

/** 참여해서 스터디원 역할이 있는지. 그 역할이 없는 서버이거나 확인하지 못했으면 막지 않는다. */
export async function isStudent(env, { roles = [] }) {
  const role = await studyRole(env).catch(console.error);
  return !role || roles.includes(role.id);
}

/** 참여한 사람에게 역할을 준다. 주지 못했으면 false. */
async function giveRole(env, { user, roles = [] }) {
  try {
    const role = await studyRole(env);
    if (role && !roles.includes(role.id)) await api(env, "PUT", `/guilds/${env.GUILD_ID}/members/${user.id}/roles/${role.id}`);
    return true;
  } catch (e) {
    console.error(e);
    forgetRole(); // 역할을 지우고 새로 만들었을 수 있다.
    return false;
  }
}

/** 내 기록을 보여준다. 처음이면 이때부터 공부시간을 재고, 역할이 없으면 준다. */
export function myRecord(it, env, ctx) {
  return later(it, env, ctx, async (answer) => {
    const { day } = kst();
    const id = it.member.user.id;
    const known = await env.DB.prepare("SELECT 1 FROM members WHERE user_id = ?1").bind(id).first();
    await join(env, it.member);
    const given = await giveRole(env, it.member);
    const headline = (known ? "**내 기록**" : `**참여 완료!** 이제 <#${env.STUDY_CHANNEL_ID}>에 들어가서 화면공유나 캠을 켜면 시간을 재요.`)
      + (given ? "" : `\n⚠️ \`${ROLE}\` 역할을 못 줬어요. 공부 채널이 안 보이면 서버 관리자에게 말해 주세요.`);
    const record = (await records(env, day, addDays(day, -365), id)).get(id);
    // 그림이 안 돼도 기록은 보여준다.
    const bar = record.goal && (await barStrip((record.minutes.get(day) ?? 0) / record.goal, true).catch(console.error));
    const chart = await weekChart(record, periods(day)["이번 주"], day).catch(console.error);
    const files = [bar && { name: "goal.png", bytes: bar }, chart && { name: "week.png", bytes: chart }].filter(Boolean);
    await answer(receipt(record, day, headline, { bar: bar && "goal.png", chart: chart && "week.png" }), files.length ? files : undefined);
    if (!known) await refreshBoard(env);
  });
}

/** 참여자로 넣는다. 이미 있으면 이름만 새로 고친다. */
export const join = (env, member) => env.DB.prepare(
  "INSERT INTO members (user_id, name, joined) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET name = ?2",
).bind(member.user.id, nameOf(member), kst().day).run();

/** 날짜가 바뀌었으면 새 현황판을 올린다. */
export async function onTick(env) {
  const { day } = kst();
  if (!(await env.DB.prepare("SELECT 1 FROM boards WHERE day = ?1").bind(day).first())) await postBoard(env, day);
}

/** since부터 day까지 사람별 기록. id를 주면 그 사람만. DB를 읽은 줄 수만큼 무료 한도가 줄어서, 필요한 날짜와 사람만 읽는다. */
export async function records(env, day, since, id) {
  const [who, whose] = id ? [" AND user_id = ?2", " AND user_id = ?3"] : ["", ""]; // 조건을 하나로 합치면 색인을 못 쓴다.
  const only = id ? [id] : [];
  const [members, study] = await env.DB.batch([
    env.DB.prepare(`SELECT user_id, name, goals.minutes AS goal, idle.last_tick AS idleTick FROM members LEFT JOIN goals USING (user_id) LEFT JOIN idle USING (user_id) WHERE joined <= ?1${who} ORDER BY joined, user_id`).bind(day, ...only),
    env.DB.prepare(`SELECT user_id, day, minutes, last_tick FROM study WHERE day >= ?1 AND day <= ?2${whose}`).bind(since, day, ...only),
  ]);
  const people = new Map(members.results.map((m) => [m.user_id, { id: m.user_id, name: m.name, goal: m.goal ?? undefined, idleTick: m.idleTick, minutes: new Map() }]));
  for (const r of study.results) {
    const p = people.get(r.user_id);
    if (!p) continue;
    p.minutes.set(r.day, r.minutes);
    if (r.day === day) p.lastTick = r.last_tick;
  }
  return people;
}

/** 오늘 현황판이 올라와 있으면 다시 그린다. since(분) 뒤로 시간이 쌓인 사람은 공부 중으로 본다. */
export async function refreshBoard(env, since) {
  const { day } = kst();
  const row = await env.DB.prepare("SELECT message_id FROM boards WHERE day = ?1").bind(day).first();
  if (row) await redraw(env, row.message_id, day, true, since);
}

async function redraw(env, messageId, day, open, since) {
  try {
    const { body, files } = await render(env, day, open, since);
    const path = `/channels/${env.CHANNEL_ID}/messages/${messageId}`;
    // 그대로인 사진은 두고 바뀐 사진만 올린다. 매번 다시 올리면 앱에서 사진이 깨져 보일 때가 있다.
    const old = attached(await api(env, "GET", path).catch(() => ({}))); // 못 읽으면 다 올린다.
    const fresh = files.filter((f) => !old.has(f.name));
    const attachments = files.filter((f) => old.has(f.name)).map((f) => ({ id: old.get(f.name), filename: f.name }));
    // 예전 모양(embeds)으로 올린 판도 고칠 수 있게 비운다.
    await api(env, "PATCH", path, { embeds: [], ...body, attachments }, fresh.length ? fresh : undefined);
  } catch (e) {
    console.error(e); // 누가 지운 판이면 고칠 게 없다.
  }
}

/** 글에 올라가 있는 사진의 이름과 번호. */
function attached({ components = [] }) {
  const files = new Map();
  for (const { media } of components.flatMap((c) => c.components ?? []).map((c) => c.accessory ?? {}))
    if (media?.attachment_id) files.set(new URL(media.url).pathname.split("/").at(-1), media.attachment_id);
  return files;
}

/** 새 현황판을 올린다. 전에 올린 판은 같은 날이면 지우고, 지난 날이면 버튼을 없앤다. */
async function postBoard(env, day) {
  const last = await env.DB.prepare("SELECT day, message_id FROM boards ORDER BY day DESC LIMIT 1").first();
  const { body, files } = await render(env, day, true);
  const msg = await api(env, "POST", `/channels/${env.CHANNEL_ID}/messages`, body, files);
  await env.DB.prepare(
    "INSERT INTO boards (day, message_id) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET message_id = ?2",
  ).bind(day, msg.id).run();
  if (last?.day === day)
    await api(env, "DELETE", `/channels/${env.CHANNEL_ID}/messages/${last.message_id}`).catch(console.error);
  else if (last) await redraw(env, last.message_id, last.day, false);
}

async function render(env, day, open, since = Math.floor(Date.now() / 60_000) - 1) {
  const all = [...(await records(env, day, day)).values()].map((p) => ({ ...p, studying: p.lastTick >= since, idle: p.idleTick >= since }));
  const people = sortBoard(all, day, open);
  const files = await pictures(env, people.filter((p) => p.minutes.get(day) || (open && presence(p))).slice(0, MAX_CARDS),
    (p) => [percent(p, day), !open || presence(p) === 2]);
  const ddays = await env.DB.prepare("SELECT user_id, name, day FROM user_ddays WHERE day >= ?1 ORDER BY day LIMIT 10").bind(day).all()
    .catch((e) => { console.error(e); return { results: [] }; }); // 디데이를 못 읽어도 현황판은 올린다.
  return { body: board(people, day, open, ddays.results), files };
}

/** 저장해 둔 사진에 테두리를 둘러 people에 파일 이름(picture)을 적고, 올릴 파일을 돌려준다. 사진이 없는 사람은 건너뛴다. ring(p): [테두리 퍼센트, 색을 켤지] */
export async function pictures(env, people, ring) {
  const files = [];
  try {
    const { results } = await env.DB.prepare("SELECT user_id, data FROM faces WHERE data IS NOT NULL AND user_id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(people.map((p) => p.id))).all();
    const saved = new Map(results.map((r) => [r.user_id, r.data]));
    for (const p of people) {
      if (!saved.has(p.id)) continue;
      const bytes = paint(saved.get(p.id), ...ring(p));
      p.picture = `${p.id}-${crc32(bytes).toString(36)}.png`; // 그림이 같으면 이름도 같다.
      files.push({ name: p.picture, bytes });
    }
  } catch (e) {
    console.error(e); // 사진이 안 되면 글자로만 보여준다.
  }
  return files;
}
