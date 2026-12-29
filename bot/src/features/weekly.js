// 월요일이 되면 지난주(월~일) 결과를 현황판 채널에 한 번 올린다.
import { api } from "../discord.js";
import { addDays, kst, periods, weekly } from "../logic.js";
import { records } from "./board.js";

export async function onTick(env, now) {
  const week = periods(kst(now).day)["이번 주"];
  // 먼저 표시해 두면 크론이 겹쳐도 두 번 올라가지 않는다.
  const { meta } = await env.DB.prepare("INSERT OR IGNORE INTO weeklies (week) VALUES (?1)").bind(week).run();
  if (!meta.changes) return;
  try {
    const sunday = addDays(week, -1);
    const people = [...(await records(env, sunday, addDays(sunday, -13))).values()];
    if (people.length) await api(env, "POST", `/channels/${env.CHANNEL_ID}/messages`, weekly(people, sunday));
  } catch (e) {
    await env.DB.prepare("DELETE FROM weeklies WHERE week = ?1").bind(week).run(); // 다음 분에 다시 해 본다.
    throw e;
  }
}
