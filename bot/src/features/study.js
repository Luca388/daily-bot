// 음성방 '공부중'에 있는 시간을 잰다. 1분마다 디스코드에 어느 방에 있는지 묻는다.
import { api, COLOR, escapeMd, options, reply, say } from "../discord.js";
import { duration, kst, periods, receipt, total } from "../logic.js";
import { records, refreshBoard } from "./attendance.js";

const ATTEND_MINUTES = 10; // 이만큼 공부하면 출석도 된다
const MAX_PEOPLE = 40; // Cloudflare 무료 요금제는 한 번에 요청을 50개까지 보낸다

const choices = Object.keys(periods("2026-01-01")).map((name) => ({ name, value: name }));
export const commands = [
  { name: "내기록", description: "내 공부시간과 잔디를 봐요 (나만 보여요)" },
  { name: "순위", description: "공부시간 순위를 봐요", options: [{ type: 3, name: "기간", description: "안 고르면 이번 주", choices }] },
];

export const onCommand = {
  async 내기록(it, env) {
    const { day } = kst();
    const id = it.member.user.id;
    const me = (await records(env, day, id)).get(id);
    if (!me) return say(`<#${env.CHANNEL_ID}>에서 \`출석하기\`를 한 번 누르면 그때부터 기록돼요.`);
    return say(receipt(me, day, "내 기록"));
  },
  async 순위(it, env) {
    const { day } = kst();
    const 기간 = options(it).기간 ?? "이번 주";
    const rows = [...(await records(env, day)).values()]
      .map((p) => ({ name: p.name, sum: total(p, periods(day)[기간], day) }))
      .filter((r) => r.sum > 0)
      .sort((a, b) => b.sum - a.sum)
      .slice(0, 20);
    if (!rows.length) return say("아직 공부한 기록이 없어요.");
    return reply({
      embeds: [{
        title: `${기간} 공부시간`,
        description: rows.map((r, i) => `${i + 1}. **${escapeMd(r.name)}** ${duration(r.sum)}`).join("\n"),
        color: COLOR,
      }],
    });
  },
};

export async function onTick(env, now) {
  const { day, time } = kst(now);
  const tick = Math.floor(now / 60_000);
  const { results } = await env.DB.prepare("SELECT user_id FROM members ORDER BY joined DESC LIMIT ?1").bind(MAX_PEOPLE).all();
  const here = (await Promise.all(results.map(async ({ user_id }) => ((await inStudyRoom(env, user_id)) ? user_id : null)))).filter(Boolean);

  let attended = 0;
  if (here.length) {
    const done = await env.DB.batch(here.flatMap((id) => [
      env.DB.prepare(
        `INSERT INTO study (user_id, day, minutes, last_tick) VALUES (?1, ?2, 1, ?3)
         ON CONFLICT (user_id, day) DO UPDATE SET minutes = minutes + 1, last_tick = ?3 WHERE last_tick < ?3`,
      ).bind(id, day, tick),
      env.DB.prepare(
        "INSERT OR IGNORE INTO checkins (user_id, day, time) SELECT user_id, day, ?3 FROM study WHERE user_id = ?1 AND day = ?2 AND minutes >= ?4",
      ).bind(id, day, time, ATTEND_MINUTES),
    ]));
    attended = done.filter((_, i) => i % 2).reduce((n, r) => n + r.meta.changes, 0);
  }

  // 출석판은 자주 고치지 않는다. 새로 출석했을 때와, 공부한 사람이 있으면 10분마다.
  const recent = tick % 10 === 0
    && (await env.DB.prepare("SELECT 1 FROM study WHERE day = ?1 AND last_tick > ?2").bind(day, tick - 10).first());
  if (attended || recent) await refreshBoard(env);
}

async function inStudyRoom(env, userId) {
  try {
    const state = await api(env, "GET", `/guilds/${env.GUILD_ID}/voice-states/${userId}`);
    return state.channel_id === env.STUDY_CHANNEL_ID;
  } catch (e) {
    if (e.status !== 404) console.error(e); // 404는 음성방에 없다는 뜻이다.
    return false;
  }
}
