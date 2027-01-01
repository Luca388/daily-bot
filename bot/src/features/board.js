import { api, nameOf, say } from "../discord.js";
import { weekChart } from "../chart.js";
import { paint } from "../face.js";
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

/** 내 기록을 보여준다. 처음이면 이때부터 공부시간을 잰다. */
export function myRecord(it, env, ctx) {
  // 그림을 붙이려면 답을 먼저 열어 두고 나중에 채워야 한다.
  ctx.waitUntil(fillRecord(it, env));
  return Response.json({ type: 5, data: { flags: 64 } });
}

async function fillRecord(it, env) {
  const answer = (body, files) => api(env, "PATCH", `/webhooks/${env.DISCORD_APP_ID}/${it.token}/messages/@original`, body, files);
  try {
    const { day } = kst();
    const id = it.member.user.id;
    const known = await env.DB.prepare("SELECT 1 FROM members WHERE user_id = ?1").bind(id).first();
    await join(env, it.member);
    const headline = known ? "**내 기록**" : `**참여 완료!** 이제 <#${env.STUDY_CHANNEL_ID}>에 들어가서 화면공유나 캠을 켜면 시간을 재요.`;
    const record = (await records(env, day, addDays(day, -365), id)).get(id);
    const chart = await weekChart(record, periods(day)["이번 주"], day).catch(console.error); // 그래프가 안 돼도 기록은 보여준다.
    await answer(receipt(record, day, headline, chart && "week.png"), chart && [{ name: "week.png", bytes: chart }]);
    if (!known) await refreshBoard(env);
  } catch (e) {
    console.error(e);
    await answer({ content: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." }).catch(console.error);
  }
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
    // 예전 모양(embeds)으로 올린 판도 고칠 수 있게 비운다.
    await api(env, "PATCH", `/channels/${env.CHANNEL_ID}/messages/${messageId}`, { embeds: [], ...body }, files);
  } catch (e) {
    console.error(e); // 누가 지운 판이면 고칠 게 없다.
  }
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
  const ddays = await env.DB.prepare("SELECT name, day FROM ddays WHERE day >= ?1 ORDER BY day LIMIT 10").bind(day).all();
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
      p.picture = `face${files.length}.png`;
      files.push({ name: p.picture, bytes });
    }
  } catch (e) {
    console.error(e); // 사진이 안 되면 글자로만 보여준다.
  }
  return files;
}
