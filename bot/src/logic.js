// 날짜 계산과 화면 구성. 네트워크나 DB를 쓰지 않는다.
import { COLOR, escapeMd } from "./discord.js";
import custom from "./emojis.js";

// 0: 공부 안 한 날, 1: 10분, 2: 1시간, 3: 3시간, 4: 5시간 이상, 5: 빈칸
const PLAIN = ["⬜", "🟩", "🟩", "🟩", "🟩", "⬛"];
const CELLS = custom.length === 6 ? custom : PLAIN; // 봇 이모지는 한 칸이 30글자쯤이라 사람이 많으면 PLAIN을 쓴다.
const BLANK = 5;
export const LEVEL_MINUTES = [10, 60, 180, 300]; // 첫 값을 넘기면 공부한 날로 친다.
const DAY_MS = 86_400_000;

export function kst(now = Date.now()) {
  const iso = new Date(now + 9 * 3_600_000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export const addDays = (day, n) =>
  new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

/** record: { minutes: 날짜별 공부한 분 Map, goal?: 하루 목표(분) } */
export const level = ({ minutes }, day) => LEVEL_MINUTES.filter((m) => (minutes.get(day) ?? 0) >= m).length;

/** 공부한 날이 며칠째 이어지는지. 오늘 아직 안 했으면 어제까지로 센다. */
export function streak(record, today) {
  let day = level(record, today) ? today : addDays(today, -1);
  let n = 0;
  for (; level(record, day); day = addDays(day, -1)) n++;
  return n;
}

/** since부터 today까지 공부한 날 수. */
export const studyDays = (record, since, today) =>
  [...record.minutes.keys()].filter((day) => day >= since && day <= today && level(record, day)).length;

/** from부터 to까지 잔디를 한 줄로 잇는다. */
export function strip(record, from, to, cells = CELLS) {
  let out = "";
  for (let day = from; day <= to; day = addDays(day, 1)) out += cells[level(record, day)];
  return out;
}

/** 이번 달 달력. 일반 달력처럼 한 줄이 일요일부터 토요일까지. 남은 날도 빈칸으로 보여줘서 달 초에도 모양이 유지된다. */
export function monthGrid(record, today) {
  const month = today.slice(0, 7);
  const first = `${month}-01`;
  let day = addDays(first, -new Date(first).getUTCDay());
  const rows = [];
  do {
    let row = "";
    for (let i = 0; i < 7; i++, day = addDays(day, 1))
      row += CELLS[day.startsWith(month) ? level(record, day) : BLANK];
    rows.push(row);
  } while (day.startsWith(month));
  return rows.join("\n");
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h}시간`, (m || !h) && `${m}분`].filter(Boolean).join(" ");
}

/** since부터 today까지 공부한 분. */
export function total({ minutes }, since, today) {
  let sum = 0;
  for (const [day, m] of minutes) if (day >= since && day <= today) sum += m;
  return sum;
}

export const DAY_NAMES = [..."월화수목금토일"];

export function periods(today) {
  const weekday = (new Date(today).getUTCDay() + 6) % 7; // 월요일이 0
  return { 오늘: today, "이번 주": addDays(today, -weekday), "이번 달": `${today.slice(0, 7)}-01` };
}

export function ddayLabel(target, today) {
  const n = Math.round((Date.parse(target) - Date.parse(today)) / DAY_MS);
  return n > 0 ? `D-${n}` : n === 0 ? "D-DAY" : `D+${-n}`;
}

/** 있는 날짜면 YYYY-MM-DD로, 아니면 null. 2027-1-5, 2027.1.5도 받는다. */
export function parseDay(text) {
  const m = text.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (!m) return null;
  const day = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const t = Date.parse(day);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === day ? day : null;
}

const label = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;


/** 그 전주와 견준 말. 전주 기록이 없으면(새로 온 사람 등) 비운다. */
function change(now, before) {
  if (!before) return "";
  return now === before ? "전주와 같음" : `전주보다 ${now > before ? "+" : "-"}${duration(Math.abs(now - before))}`;
}

/** 오늘 목표를 얼마나 했는지. 다 채우면 넘친 시간은 빼고 "3시간 ✅"처럼 보여준다. */
function progress({ minutes, goal }, day) {
  const studied = minutes.get(day) ?? 0;
  return studied >= goal ? `${duration(goal)} ✅` : `${duration(studied)} / ${duration(goal)}`;
}

export const MAX_CARDS = 10; // 디스코드가 글 하나에 요소를 40개까지만 받는다. 한 사람이 3개를 쓴다.
const MAX_BOARD_TEXT = 3900; // 글 전체의 글자 수는 4000자까지
const text = (content) => ({ type: 10, content });

const done = ({ minutes }, today) => minutes.get(today) ?? 0;
/** 2: 공부 중, 1: 방에 있지만 화면공유와 캠이 꺼짐, 0: 없음 */
export const presence = (p) => (p.idle ? 1 : p.studying ? 2 : 0);
/** 오늘 목표를 채운 퍼센트(0~100). 목표가 없으면 0. */
export const percent = (p, today) => (p.goal ? Math.min(100, Math.floor((done(p, today) / p.goal) * 100)) : 0);

/** 공부 중인 사람, 많이 한 사람 순서. */
export const sortBoard = (people, today, open = true) =>
  [...people].sort((a, b) => (open ? presence(b) - presence(a) : 0) || done(b, today) - done(a, today));

const STATE = ["💤 쉬는 중", "⏸️ 화공·캠 꺼짐", "🔥 공부 중"];

/** 사진 옆에 한 사람을 크게 보여준다. */
function card(p, today, open) {
  const n = percent(p, today);
  const small = [open && STATE[presence(p)], p.goal && `목표 ${duration(p.goal)} ${n === 100 ? "✅" : `${n}%`}`].filter(Boolean).join(" · ");
  return {
    type: 9,
    components: [text(`**${escapeMd(p.name)}**\n### ${duration(done(p, today))}${small && `\n-# ${small}`}`)],
    accessory: { type: 11, media: { url: `attachment://${p.picture}` } },
  };
}

/** 사진이 없는 사람은 글자로만 보여준다. 넘치면 몇 명이 빠졌는지 적는다. */
function rest(people, today, open, room) {
  const studied = people.filter((p) => done(p, today) || (open && presence(p)));
  const lines = studied.map((p) => `${open ? `${STATE[presence(p)].split(" ")[0]} ` : ""}**${escapeMd(p.name)}** ${duration(done(p, today))}${percent(p, today) === 100 ? " ✅" : ""}`);
  const names = people.filter((p) => !studied.includes(p)).map((p) => escapeMd(p.name));
  return fit([...lines.map((l) => `${l}\n`), ...names.map((n, i) => (i ? `, ${n}` : `-# ${open ? "아직" : "쉰 날"}: ${n}`))], room);
}

/** 한 사람에 하나씩인 pieces를 이어 붙인다. room자를 넘치면 몇 명이 빠졌는지 적는다. */
function fit(pieces, room) {
  let out = "";
  for (const [i, piece] of pieces.entries()) {
    if (out.length + piece.length > room - 20) return `${out} … 외 ${pieces.length - i}명`;
    out += piece;
  }
  return out.trim();
}

/** people: sortBoard로 늘어놓은 [{ name, picture?: 붙인 사진 파일 이름, studying?: 지금 공부 중인지, idle?: 방에 있지만 화면공유와 캠이 꺼졌는지, ...record }], ddays: [{ name, day }] */
export function board(people, today, open = true, ddays = []) {
  const busy = people.filter((p) => open && presence(p) === 2).length;
  const cards = people.filter((p) => p.picture).slice(0, MAX_CARDS).map((p) => card(p, today, open));
  const others = people.filter((p) => !p.picture);
  const top = text(`## ${label(today)} ${busy ? `· ${busy}명 공부 중` : "공부"}`);
  const dday = ddays.length ? [text(ddays.slice(0, 10).map((d) => `**${ddayLabel(d.day, today)}** ${escapeMd(d.name)}`).join("\n"))] : [];
  const used = [top, ...cards.flatMap((c) => c.components), ...dday].reduce((n, t) => n + t.content.length, 0);
  const small = people.length ? rest(others, today, open, MAX_BOARD_TEXT - used) : "아직 아무도 없어요. 아래 버튼을 눌러 참여해 보세요.";
  const line = cards.length <= 6 ? [{ type: 14 }] : []; // 사람이 적으면 사이에 줄을 긋는다.
  return {
    flags: 1 << 15, // 요소로 꾸민 글
    components: [{
      type: 17,
      accent_color: COLOR,
      components: [
        top,
        ...cards.flatMap((c) => [...line, c]),
        ...(small ? [text(small)] : []),
        ...dday,
        ...(open ? [{ type: 1, components: [
          { type: 2, style: 3, label: "참여 · 내 기록", custom_id: "join" },
          { type: 2, style: 2, label: "방 만들기", custom_id: "room-new" },
        ] }] : []),
      ],
    }],
  };
}

/** 공부한 시간(sum)이 많은 사람부터 늘어놓고 순위(rank)를 매긴다. 같으면 같은 순위이고, 쉰 사람은 rank가 없다. */
export function rankBySum(rows) {
  return [...rows].sort((a, b) => b.sum - a.sum)
    .map((r) => ({ ...r, rank: r.sum ? 1 + rows.filter((o) => o.sum > r.sum).length : undefined }));
}

/** 일요일로 끝나는 한 주의 순위. */
export function ranking(people, sunday) {
  const monday = addDays(sunday, -6);
  return rankBySum(people.map((p) => ({
    ...p,
    sum: total(p, monday, sunday),
    before: total(p, addDays(monday, -7), addDays(monday, -1)),
    days: studyDays(p, monday, sunday),
    goals: p.goal && [...p.minutes].filter(([d, m]) => d >= monday && d <= sunday && m >= p.goal).length,
  })));
}

const MEDALS = ["", "🥇 ", "🥈 ", "🥉 "];
const place = (r) => `${MEDALS[r.rank] ?? ""}${r.rank}위`;

/** 그 주에 눈에 띄는 기록. 해당하는 사람이 없는 줄은 뺀다. */
function highlights(rows, monday, sunday) {
  const best = (list, value) => { // 값이 가장 큰 사람들. 같으면 함께 적는다.
    const top = Math.max(0, ...list.map(value));
    const names = top ? list.filter((r) => value(r) === top).slice(0, 3).map((r) => `**${escapeMd(r.name)}**`).join(", ") : "";
    return { top, names };
  };
  const longest = best(rows, (r) => Math.max(0, ...[...r.minutes].filter(([d]) => d >= monday && d <= sunday).map(([, m]) => m)));
  const grown = best(rows.filter((r) => r.before), (r) => r.sum - r.before);
  const goal = best(rows, (r) => r.goals ?? 0);
  return [
    longest.top && `🔥 하루 최고 기록 ${longest.names} ${duration(longest.top)}`,
    grown.top && `📈 제일 많이 늘었어요 ${grown.names} +${duration(grown.top)}`,
    goal.top && `🎯 목표를 제일 많이 채웠어요 ${goal.names} ${goal.top}일`,
    `⏱️ 다 같이 공부한 시간 **${duration(rows.reduce((n, r) => n + r.sum, 0))}**`,
  ].filter(Boolean).join("\n");
}

/** 한 주의 결과. rows: ranking의 결과에 사진 파일 이름(picture)을 더한 것, chart: 붙인 그래프 파일 이름 */
export function weekly(rows, sunday, chart) {
  const monday = addDays(sunday, -6);
  const shown = rows.filter((r) => r.rank && r.picture).slice(0, MAX_CARDS);
  const cells = shown.length <= 6 ? CELLS : PLAIN; // 봇 이모지는 글자 수를 많이 차지한다.
  const cards = shown.map((r) => {
    const small = [change(r.sum, r.before), `공부한 날 ${r.days}일`, r.goals !== undefined && `목표 달성 ${r.goals}일`].filter(Boolean).join(" · ");
    return {
      type: 9,
      components: [text(`**${place(r)} ${escapeMd(r.name)}**\n### ${duration(r.sum)}\n${strip(r, monday, sunday, cells)}\n-# ${small}`)],
      accessory: { type: 11, media: { url: `attachment://${r.picture}` } },
    };
  });
  const top = text(`## 지난주 결과\n${label(monday)} ~ ${label(sunday)}`);
  const awards = text(highlights(rows, monday, sunday));
  const others = rows.filter((r) => r.rank && !shown.includes(r)).map((r) => `**${place(r)} ${escapeMd(r.name)}** ${duration(r.sum)}${r.before ? ` (${change(r.sum, r.before)})` : ""}\n`);
  const rested = rows.filter((r) => !r.rank).map((r, i) => `${i ? ", " : "-# 쉰 사람: "}${escapeMd(r.name)}`);
  const used = [top, awards, ...cards.flatMap((c) => c.components)].reduce((n, t) => n + t.content.length, 0);
  const small = fit([...others, ...rested], MAX_BOARD_TEXT - used);
  const line = cards.length <= 6 ? [{ type: 14 }] : [];
  return {
    flags: 1 << 15,
    components: [{
      type: 17,
      accent_color: COLOR,
      components: [
        top,
        ...(chart ? [{ type: 12, items: [{ media: { url: `attachment://${chart}` } }] }] : []),
        ...cards.flatMap((c) => [...line, c]),
        ...(small ? [text(small)] : []),
        ...line,
        awards,
      ],
    }],
  };
}

/** 내 순위와 바로 앞(1위면 바로 뒤) 사람과의 차이. */
function position(rows, me) {
  if (!me) return "아직 기록이 없어요. 지금 시작하면 바로 순위에 들어가요 🔥";
  const now = `지금 ${rows.some((r) => r !== me && r.rank === me.rank) ? "공동 " : ""}${me.rank}위예요`;
  const ahead = rows.findLast((r) => r.sum > me.sum);
  if (ahead) return `${now}. ${ahead.rank}위까지 ${duration(ahead.sum - me.sum)} 남았어요 🔥`;
  const behind = rows.find((r) => r.sum < me.sum);
  return behind ? `${now}. ${behind.rank}위와 ${duration(me.sum - behind.sum)} 차이예요 🔥` : `${now} 🔥`;
}

const MAX_RANKS = 20;
export const MAX_BARS = 5; // 막대 그림까지 붙이는 사람 수

/** 나만 보는 순위. rows: rankBySum의 결과에서 쉰 사람을 뺀 것, id: 보는 사람, bars: 위에서부터 한 사람씩 붙인 막대 그림의 파일 이름 */
export function standing(rows, id, period, bars = []) {
  const me = rows.find((r) => r.id === id);
  const line = (r) => `${MEDALS[r.rank] ?? `${r.rank}위 `}**${escapeMd(r.name)}** ${duration(r.sum)}${r === me ? " ← 나" : ""}`;
  const rest = rows.slice(bars.length, MAX_RANKS).map(line);
  if (rows.indexOf(me) >= MAX_RANKS) rest.push("…", line(me)); // 내가 아래에 있어도 보인다.
  const summary = rows.length ? position(rows, me) : "아직 공부한 사람이 없어요. 지금 시작하면 1위예요 🔥";
  return {
    flags: 1 << 15,
    attachments: [], // 기간을 바꿨을 때 앞의 막대를 지운다.
    components: [{
      type: 17,
      accent_color: COLOR,
      components: [
        text(`### ${period} 공부시간\n${summary}`),
        ...(rows.length ? [{ type: 14 }] : []),
        ...bars.flatMap((name, i) => [text(line(rows[i])), { type: 12, items: [{ media: { url: `attachment://${name}` } }] }]),
        ...(rest.length ? [text(rest.join("\n"))] : []),
        { type: 1, components: Object.keys(periods("2026-01-01")).map((name) =>
          ({ type: 2, style: name === period ? 3 : 2, label: name, custom_id: `rank:${name}`, disabled: name === period })) },
      ],
    }],
  };
}

/** 나만 보는 내 기록. chart가 있으면 그 이름으로 붙인 막대그래프를 같이 보여준다. */
export function receipt(record, today, headline, chart) {
  const sums = Object.entries(periods(today)).map(([name, since]) => `${name} **${duration(total(record, since, today))}**`);
  return {
    embeds: [
      {
        description: [
          headline,
          sums.join(" · "),
          record.goal ? `오늘 목표 ${progress(record, today)}` : "하루 목표는 `/목표`로 정할 수 있어요.",
        ].join("\n"),
        color: COLOR,
        ...(chart && { image: { url: `attachment://${chart}` } }),
      },
      {
        title: `이번 달 ${studyDays(record, `${today.slice(0, 7)}-01`, today)}일 공부 · ${streak(record, today)}일 연속`,
        description: monthGrid(record, today),
        color: COLOR,
      },
    ],
  };
}
