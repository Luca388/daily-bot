// 공부용 음성방에서 화면공유나 캠을 켠 시간을 잰다. 1분마다 디스코드에 어느 방에 있는지 묻는다.
import { barStrip } from "../chart.js";
import { api, later, nameOf, options, say } from "../discord.js";
import { duration, kst, MAX_BARS, periods, rankBySum, standing, total } from "../logic.js";
import { saveFace } from "./faces.js";
import { join, myRecord, records, refreshBoard } from "./board.js";
import { listRooms, sweepRooms } from "./rooms.js";

const MAX_PEOPLE = 40; // Cloudflare 무료 요금제는 한 번에 요청을 50개까지 보낸다
const TURNS = 5; // 그중 오래 안 온 사람을 돌아가며 확인하는 자리

/** 이번 분에 확인할 사람. list는 최근에 공부한 순서다. 다 못 보면 끝의 몇 자리는 나머지 사람을 차례로 넣어, 돌아온 사람도 알아챈다. */
export function pick(list, tick) {
  if (list.length <= MAX_PEOPLE) return list;
  const top = list.slice(0, MAX_PEOPLE - TURNS), rest = list.slice(MAX_PEOPLE - TURNS);
  const from = (tick * TURNS) % rest.length;
  return [...top, ...[...rest.slice(from), ...rest.slice(0, from)].slice(0, TURNS)];
}

const choices = Object.keys(periods("2026-01-01")).map((name) => ({ name, value: name }));
export const commands = [
  { name: "내기록", description: "내 공부시간과 잔디를 봐요 (나만 보여요)" },
  { name: "순위", description: "공부시간 순위를 봐요 (나만 보여요)", options: [{ type: 3, name: "기간", description: "안 고르면 이번 주", choices }] },
  { name: "목표", description: "하루 공부 목표를 정해요", options: [{ type: 10, name: "시간", description: "예: 3, 1.5 (0을 넣으면 목표를 지워요)", required: true, min_value: 0, max_value: 16 }] },
];

export const onCommand = {
  내기록: myRecord,
  async 목표(it, env, ctx) {
    const minutes = Math.round(options(it).시간 * 60);
    const id = it.member.user.id;
    await join(env, it.member);
    await (minutes
      ? env.DB.prepare("INSERT INTO goals (user_id, minutes) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET minutes = ?2").bind(id, minutes)
      : env.DB.prepare("DELETE FROM goals WHERE user_id = ?1").bind(id)
    ).run();
    ctx.waitUntil(refreshBoard(env));
    return say(minutes ? `하루 목표를 ${duration(minutes)}으로 정했어요. 채우면 현황판에 ✅가 붙어요.` : "목표를 지웠어요.");
  },
  순위: (it, env, ctx) => showRanks(it, env, ctx, options(it).기간),
};
export const onButton = { rank: (it, env, ctx, period) => showRanks(it, env, ctx, period, true) };

function showRanks(it, env, ctx, period = "이번 주", update) {
  return later(it, env, ctx, async (answer) => {
    const { day } = kst();
    const since = periods(day)[period];
    const people = [...(await records(env, day, since)).values()].map((p) => ({ id: p.id, name: p.name, sum: total(p, since, day) }));
    const rows = rankBySum(people).filter((r) => r.rank);
    const id = it.member.user.id;
    const bars = await Promise.all(rows.slice(0, MAX_BARS).map(async (r, i) => ({ name: `bar${i}.png`, bytes: await barStrip(r.sum / rows[0].sum, r.id === id) })))
      .catch((e) => { console.error(e); return []; }); // 막대가 안 돼도 순위는 보여준다.
    await answer(standing(rows, id, period, bars.map((b) => b.name)), bars.length ? bars : undefined);
  }, update);
}

export async function onTick(env, now) {
  const { day } = kst(now);
  const tick = Math.floor(now / 60_000);
  // 최근에 공부했거나 방에 있었거나 참여한 순서. 사람마다 마지막 공부 기록 한 줄만 읽는다.
  const { results } = await env.DB.prepare(
    `SELECT members.user_id, name, faces.avatar AS face, faces.data IS NULL AS missing
     FROM members LEFT JOIN faces ON faces.user_id = members.user_id LEFT JOIN idle ON idle.user_id = members.user_id
     ORDER BY MAX(
       COALESCE((SELECT last_tick FROM study WHERE study.user_id = members.user_id ORDER BY day DESC LIMIT 1), 0),
       COALESCE(idle.last_tick, 0), unixepoch(joined) / 60) DESC, members.user_id`,
  ).all();
  const rooms = await listRooms(env).catch((e) => { console.error(e); return []; }); // 방을 못 읽어도 시간은 잰다.
  const at = await Promise.all(pick(results, tick).map(async (m) => ({ ...m, ...(await voiceState(env, m.user_id)) })));
  const inRoom = at.filter((p) => p.room && (p.room === env.STUDY_CHANNEL_ID || rooms.some((r) => r.focus_id === p.room)));
  const here = inRoom.filter((p) => p.live).map((p) => p.user_id);
  const idle = inRoom.filter((p) => !p.live).map((p) => p.user_id); // 화면공유와 캠이 꺼져 있어 시간을 재지 않는 사람

  const [wasHere, wasIdle] = await env.DB.batch([
    env.DB.prepare("SELECT user_id FROM study WHERE day = ?1 AND last_tick = ?2").bind(day, tick - 1),
    env.DB.prepare("SELECT user_id FROM idle WHERE last_tick = ?1").bind(tick - 1),
  ]);
  // 여러 사람을 문장 하나로 저장한다. (WHERE true는 SQLite가 ON CONFLICT를 JOIN으로 읽지 않게 하는 표시)
  const writes = [];
  if (here.length) writes.push(env.DB.prepare(
    `INSERT INTO study (user_id, day, minutes, last_tick) SELECT value, ?2, 1, ?3 FROM json_each(?1) WHERE true
     ON CONFLICT (user_id, day) DO UPDATE SET minutes = minutes + 1, last_tick = ?3 WHERE last_tick < ?3`,
  ).bind(JSON.stringify(here), day, tick));
  if (idle.length) writes.push(env.DB.prepare(
    `INSERT INTO idle (user_id, last_tick) SELECT value, ?2 FROM json_each(?1) WHERE true
     ON CONFLICT (user_id) DO UPDATE SET last_tick = ?2`,
  ).bind(JSON.stringify(idle), tick));
  const renamed = at.filter((p) => p.nick && p.nick !== p.name);
  writes.push(...renamed.map((p) => env.DB.prepare("UPDATE members SET name = ?2 WHERE user_id = ?1").bind(p.user_id, p.nick)));
  if (writes.length) await env.DB.batch(writes);

  // 현황판은 누가 들어오거나 나가거나 화면을 켜고 껐을 때, 이름을 바꿨을 때와, 공부한 사람이 있으면 10분마다 고친다.
  const changed = (before, now) => before.results.length !== now.length || before.results.some((r) => !now.includes(r.user_id));
  const recent = tick % 10 === 0
    && (await env.DB.prepare("SELECT 1 FROM study WHERE day = ?1 AND last_tick > ?2").bind(day, tick - 10).first());
  if (changed(wasHere, here) || changed(wasIdle, idle) || renamed.length || recent) await refreshBoard(env, tick);
  // 한 번에 쓸 수 있는 시간이 짧아서, 판을 안 고친 분에 한 사람씩만 사진을 만든다.
  else if (await saveFace(env, inRoom, tick)) await refreshBoard(env, tick);

  // 위치를 못 읽은 사람이 있으면 어느 방에 있을지 모르니 모든 방에 사람이 있는 것으로 본다.
  const unsure = at.some((p) => p.room === undefined);
  if (rooms.length) await sweepRooms(env, tick, rooms.filter((r) => unsure || at.some((p) => p.room === r.focus_id || p.room === r.rest_id)));
}

/** 지금 있는 음성방(room), 화면공유나 캠을 켰는지(live), 프로필 사진 번호(avatar), 지금 이름(nick). 음성방에 없으면 room이 null, 확인하지 못했으면 undefined. */
async function voiceState(env, userId) {
  try {
    const { channel_id, self_stream, self_video, member } = await api(env, "GET", `/guilds/${env.GUILD_ID}/voice-states/${userId}`);
    return { room: channel_id, live: Boolean(self_stream || self_video), avatar: member?.user.avatar, nick: member && nameOf(member) };
  } catch (e) {
    if (e.status === 404 || e.status === 403) return { room: null }; // 음성방에 없거나, 봇이 못 들어가는 비공개 방에 있다.
    console.error(e);
    return { room: undefined };
  }
}
