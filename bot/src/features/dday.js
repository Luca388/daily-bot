import { COLOR, escapeMd, input, inputs, options, reply, say } from "../discord.js";
import { ddayLabel, kst, label, parseDay } from "../logic.js";
import { refreshBoard } from "./board.js";

export const commands = [
  {
    name: "디데이",
    description: "시험이나 마감까지 남은 날",
    options: [
      { type: 1, name: "추가", description: "내 디데이를 넣거나 날짜를 바꿔요" },
      { type: 1, name: "삭제", description: "내 디데이를 지워요", options: [
        { type: 3, name: "이름", description: "예: 정보보안기사", required: true, max_length: 50 },
      ] },
      { type: 1, name: "목록", description: "모두의 남은 디데이를 봐요" },
    ],
  },
];

const form = () => Response.json({
  type: 9,
  data: {
    custom_id: "dday",
    title: "디데이 추가",
    components: [
      input("name", "이름", { required: true, max_length: 50, placeholder: "예: 정보보안기사" }),
      input("day", "날짜 (연-월-일)", { required: true, max_length: 20, placeholder: "예: 2027-03-14" }),
    ],
  },
});

// 누가 넣었는지 모르는 예전 디데이(user_id가 빈 글자)는 아무나 지우거나 다시 넣어서 자기 것으로 만들 수 있다.
export const onCommand = {
  async 디데이(it, env, ctx) {
    const { sub, 이름 } = options(it);
    const today = kst().day;
    if (sub === "추가") return form();
    if (sub === "삭제") {
      const { meta } = await env.DB.prepare("DELETE FROM user_ddays WHERE name = ?1 AND user_id IN (?2, '')").bind(이름, it.member.user.id).run();
      if (!meta.changes) return say("내가 넣은 디데이 중에 그 이름이 없어요. `/디데이 목록`에서 확인해 주세요.");
      ctx.waitUntil(refreshBoard(env));
      return say("지웠어요.");
    }
    const { results } = await env.DB.prepare("SELECT user_id, user_ddays.name, day, members.name AS owner FROM user_ddays LEFT JOIN members USING (user_id) WHERE day >= ?1 ORDER BY day LIMIT 25").bind(today).all();
    if (!results.length) return say("아직 디데이가 없어요.");
    const year = (day) => (day.slice(0, 4) === today.slice(0, 4) ? "" : `${day.slice(0, 4)}년 `);
    const owner = (d) => (d.user_id ? ` · ${d.owner ? escapeMd(d.owner) : `<@${d.user_id}>`}` : "");
    const description = results.map((d) => `**${ddayLabel(d.day, today)}** ${escapeMd(d.name)} · ${year(d.day)}${label(d.day)}${owner(d)}`).join("\n");
    return reply({ flags: 64, embeds: [{ title: "디데이", description, color: COLOR }] });
  },
};

export const onModal = {
  async dday(it, env, ctx) {
    const { name, day: written } = inputs(it);
    const today = kst().day;
    const day = parseDay(written);
    if (!name) return say("이름을 써 주세요.");
    if (!day) return say("날짜는 `2027-03-14`처럼 써 주세요.");
    if (day < today) return say("이미 지난 날짜예요.");
    await env.DB.prepare("INSERT INTO user_ddays (user_id, name, day) VALUES (?1, ?2, ?3) ON CONFLICT (user_id, name) DO UPDATE SET day = ?3").bind(it.member.user.id, name, day).run();
    await env.DB.prepare("DELETE FROM user_ddays WHERE user_id = '' AND name = ?1").bind(name).run();
    ctx.waitUntil(refreshBoard(env));
    return say(`**${escapeMd(name)}** ${ddayLabel(day, today)}. 현황판에 내 이름과 같이 나와요.`);
  },
};
