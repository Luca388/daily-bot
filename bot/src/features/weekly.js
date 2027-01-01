// 월요일이 되면 지난주(월~일) 결과를 현황판 채널에 한 번 올린다.
import { api } from "../discord.js";
import { rankChart } from "../chart.js";
import { addDays, kst, MAX_CARDS, periods, ranking, weekly } from "../logic.js";
import { pictures, records } from "./board.js";

export async function onTick(env, now) {
  const { day, time } = kst(now);
  if (time < "00:02") return; // 밤 12시에는 새 현황판을 그리느라 바빠서 조금 뒤에 한다.
  const week = periods(day)["이번 주"];
  // 먼저 표시해 두면 크론이 겹쳐도 두 번 올라가지 않는다.
  const { meta } = await env.DB.prepare("INSERT OR IGNORE INTO weeklies (week) VALUES (?1)").bind(week).run();
  if (!meta.changes) return;
  try {
    const sunday = addDays(week, -1);
    const rows = ranking([...(await records(env, sunday, addDays(sunday, -13))).values()], sunday);
    const top = rows.filter((r) => r.rank).slice(0, MAX_CARDS);
    if (!top.length) return; // 아무도 공부하지 않은 주는 올리지 않는다.
    // 막대는 5위까지만 그린다. 더 그리면 무료 한도(한 번에 CPU 10ms)를 넘길 수 있다.
    const chart = await rankChart(top.slice(0, 5).map((r) => ({ rank: r.rank, minutes: r.sum }))).catch(console.error);
    const files = await pictures(env, top, (r) => [r.rank === 1 ? 100 : 0, true]); // 1위만 초록 테두리
    if (chart) files.push({ name: "rank.png", bytes: chart });
    await api(env, "POST", `/channels/${env.CHANNEL_ID}/messages`, weekly(rows, sunday, chart && "rank.png"), files);
  } catch (e) {
    await env.DB.prepare("DELETE FROM weeklies WHERE week = ?1").bind(week).run(); // 다음 분에 다시 해 본다.
    throw e;
  }
}
