import { COLOR, escapeMd, options, reply, say } from "../discord.js";
import { ddayLabel, kst, label, parseDay } from "../logic.js";
import { refreshBoard } from "./board.js";

const name = { type: 3, name: "이름", description: "예: 정보보안기사", required: true, max_length: 50 };

export const commands = [
  {
    name: "디데이",
    description: "시험이나 마감까지 남은 날",
    options: [
      { type: 1, name: "추가", description: "디데이를 넣거나 날짜를 바꿔요", options: [name, { type: 3, name: "날짜", description: "예: 2027-03-14", required: true }] },
      { type: 1, name: "삭제", description: "디데이를 지워요", options: [name] },
      { type: 1, name: "목록", description: "남은 디데이를 봐요" },
    ],
  },
];

export const onCommand = {
  async 디데이(it, env, ctx) {
    const { sub, 이름, 날짜 } = options(it);
    const today = kst().day;
    if (sub === "추가") {
      const day = parseDay(날짜);
      if (!day) return say("날짜는 `2027-03-14`처럼 써 주세요.");
      if (day < today) return say("이미 지난 날짜예요.");
      await env.DB.prepare("INSERT INTO ddays (name, day) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET day = ?2").bind(이름, day).run();
      ctx.waitUntil(refreshBoard(env));
      return say(`**${escapeMd(이름)}** ${ddayLabel(day, today)}. 현황판에 넣었어요.`);
    }
    if (sub === "삭제") {
      const { meta } = await env.DB.prepare("DELETE FROM ddays WHERE name = ?1").bind(이름).run();
      if (!meta.changes) return say("그런 이름의 디데이가 없어요. `/디데이 목록`에서 확인해 주세요.");
      ctx.waitUntil(refreshBoard(env));
      return say("지웠어요.");
    }
    const { results } = await env.DB.prepare("SELECT name, day FROM ddays WHERE day >= ?1 ORDER BY day LIMIT 25").bind(today).all();
    if (!results.length) return say("아직 디데이가 없어요.");
    const year = (day) => (day.slice(0, 4) === today.slice(0, 4) ? "" : `${day.slice(0, 4)}년 `);
    const description = results.map((d) => `**${ddayLabel(d.day, today)}** ${escapeMd(d.name)} · ${year(d.day)}${label(d.day)}`).join("\n");
    return reply({ flags: 64, embeds: [{ title: "디데이", description, color: COLOR }] });
  },
};
