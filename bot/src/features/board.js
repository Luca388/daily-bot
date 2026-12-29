import { api, nameOf, say } from "../discord.js";
import { addDays, board, kst, receipt } from "../logic.js";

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
export async function myRecord(it, env, ctx) {
  const { day } = kst();
  const id = it.member.user.id;
  const known = await env.DB.prepare("SELECT 1 FROM members WHERE user_id = ?1").bind(id).first();
  await env.DB.prepare(
    "INSERT INTO members (user_id, name, joined) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET name = ?2",
  ).bind(id, nameOf(it.member), day).run();
  if (!known) ctx.waitUntil(refreshBoard(env));
  const headline = known ? "내 기록" : `참여 완료! 이제 <#${env.STUDY_CHANNEL_ID}>에 들어가면 시간을 자동으로 재요.`;
  return say(receipt((await records(env, day, id)).get(id), day, headline));
}

/** 날짜가 바뀌었으면 새 현황판을 올린다. */
export async function onTick(env) {
  const { day } = kst();
  if (!(await env.DB.prepare("SELECT 1 FROM boards WHERE day = ?1").bind(day).first())) await postBoard(env, day);
}

/** 사람별 최근 1년 기록. id를 주면 그 사람만. */
export async function records(env, day, id = null) {
  const since = addDays(day, -366);
  const [members, study] = await env.DB.batch([
    env.DB.prepare("SELECT user_id, name FROM members WHERE joined <= ?1 AND (?2 IS NULL OR user_id = ?2) ORDER BY joined, user_id").bind(day, id),
    env.DB.prepare("SELECT user_id, day, minutes FROM study WHERE day > ?1 AND day <= ?2 AND (?3 IS NULL OR user_id = ?3)").bind(since, day, id),
  ]);
  const people = new Map(members.results.map((m) => [m.user_id, { name: m.name, minutes: new Map() }]));
  for (const r of study.results) people.get(r.user_id)?.minutes.set(r.day, r.minutes);
  return people;
}

/** 오늘 현황판이 올라와 있으면 내용을 다시 그린다. */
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

/** 새 현황판을 올리고, 전에 올린 판의 버튼을 없앤다. */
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
