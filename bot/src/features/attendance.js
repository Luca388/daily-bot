import { api, nameOf, say } from "../discord.js";
import { addDays, board, emptyRecord, kst, receipt } from "../logic.js";

export const commands = [
  { name: "출석판", description: "오늘 출석판을 새로 올려요", default_member_permissions: "32" },
];

export const onCommand = {
  async 출석판(it, env) {
    await postBoard(env, kst().day);
    return say("오늘 출석판을 올렸어요.");
  },
};

export const onButton = {
  async checkin(it, env, ctx, day) {
    if (day !== kst().day)
      return say("지난 출석판이에요. 새 출석판에서 눌러 주세요. 안 보이면 관리자가 `/출석판`으로 올릴 수 있어요.");
    const { record, already } = await attend(it.member, env);
    if (!already) ctx.waitUntil(refreshBoard(env));
    return say(receipt(record, day, already ? "오늘은 이미 출석했어요." : "출석 완료!"));
  },
};

/** 날짜가 바뀌었으면 새 출석판을 올린다. */
export async function onTick(env) {
  const { day } = kst();
  if (!(await env.DB.prepare("SELECT 1 FROM boards WHERE day = ?1").bind(day).first())) await postBoard(env, day);
}

/** 오늘 출석으로 기록한다. 처음 온 사람은 이때부터 공부시간도 잰다. */
export async function attend(member, env) {
  const { day, time } = kst();
  const id = member.user.id;
  const [, insert] = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO members (user_id, name, joined) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET name = ?2",
    ).bind(id, nameOf(member), day),
    env.DB.prepare("INSERT OR IGNORE INTO checkins (user_id, day, time) VALUES (?1, ?2, ?3)").bind(id, day, time),
  ]);
  return { already: insert.meta.changes === 0, record: (await records(env, day, id)).get(id) };
}

/** 사람별 최근 1년 기록. id를 주면 그 사람만. */
export async function records(env, day, id = null) {
  const since = addDays(day, -366);
  const [members, checkins, study] = await env.DB.batch([
    env.DB.prepare("SELECT user_id, name FROM members WHERE joined <= ?1 AND (?2 IS NULL OR user_id = ?2) ORDER BY joined, user_id").bind(day, id),
    env.DB.prepare("SELECT user_id, day, time FROM checkins WHERE day > ?1 AND day <= ?2 AND (?3 IS NULL OR user_id = ?3)").bind(since, day, id),
    env.DB.prepare("SELECT user_id, day, minutes FROM study WHERE day > ?1 AND day <= ?2 AND (?3 IS NULL OR user_id = ?3)").bind(since, day, id),
  ]);
  const people = new Map(members.results.map((m) => [m.user_id, { name: m.name, ...emptyRecord() }]));
  for (const r of checkins.results) {
    const p = people.get(r.user_id);
    if (!p) continue;
    p.days.add(r.day);
    if (r.day === day) p.time = r.time;
  }
  for (const r of study.results) people.get(r.user_id)?.minutes.set(r.day, r.minutes);
  return people;
}

/** 오늘 출석판이 올라와 있으면 내용을 다시 그린다. */
export async function refreshBoard(env) {
  const { day } = kst();
  const row = await env.DB.prepare("SELECT message_id FROM boards WHERE day = ?1").bind(day).first();
  if (row) await redraw(env, row.message_id, day, true);
}

async function redraw(env, messageId, day, open) {
  try {
    await api(env, "PATCH", `/channels/${env.CHANNEL_ID}/messages/${messageId}`, await render(env, day, open));
  } catch (e) {
    console.error(e); // 누가 지운 판이면 고칠 게 없다.
  }
}

/** 새 출석판을 올리고, 전에 올린 판의 버튼을 없앤다. */
async function postBoard(env, day) {
  const last = await env.DB.prepare("SELECT day, message_id FROM boards ORDER BY day DESC LIMIT 1").first();
  const msg = await api(env, "POST", `/channels/${env.CHANNEL_ID}/messages`, await render(env, day, true));
  await env.DB.prepare(
    "INSERT INTO boards (day, message_id) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET message_id = ?2",
  ).bind(day, msg.id).run();
  if (last) await redraw(env, last.message_id, last.day, false);
}

async function render(env, day, open) {
  const people = await records(env, day);
  const ddays = await env.DB.prepare("SELECT name, day FROM ddays WHERE day >= ?1 ORDER BY day LIMIT 10").bind(day).all();
  return board([...people.values()], day, open, ddays.results);
}
