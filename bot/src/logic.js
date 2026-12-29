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

/** 이번 달 달력. 한 줄이 일요일부터 토요일까지. */
export function monthGrid(record, today) {
  const month = today.slice(0, 7);
  const first = `${month}-01`;
  let day = addDays(first, -new Date(first).getUTCDay());
  const rows = [];
  do {
    let row = "";
    for (let i = 0; i < 7; i++, day = addDays(day, 1))
      row += CELLS[!day.startsWith(month) || day > today ? BLANK : level(record, day)];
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

const MAX_TEXT = 4000; // 임베드 본문 제한은 4096자

/** 한 사람에 한 줄. 그래도 넘치면 몇 명이 빠졌는지 적는다. */
function lines(rows) {
  let out = "";
  for (const [i, row] of rows.entries()) {
    if (out.length + row.length > MAX_TEXT) return `${out}… 외 ${rows.length - i}명`;
    out += row + "\n";
  }
  return out.trim();
}

/** 그 전주와 견준 말. 전주 기록이 없으면(새로 온 사람 등) 비운다. */
function change(now, before) {
  if (!before) return "";
  return now === before ? " (전주와 같음)" : ` (전주보다 ${now > before ? "+" : "-"}${duration(Math.abs(now - before))})`;
}

/** 일요일로 끝나는 한 주의 결과. 공부시간이 많은 사람부터. */
export function weekly(people, sunday, cells = CELLS) {
  const monday = addDays(sunday, -6);
  const rows = people
    .map((p) => ({
      name: p.name,
      strip: strip(p, monday, sunday, cells),
      plain: strip(p, monday, sunday, PLAIN),
      minutes: total(p, monday, sunday),
      before: total(p, addDays(monday, -7), addDays(monday, -1)),
      days: studyDays(p, monday, sunday),
      goals: p.goal && [...p.minutes].filter(([d, m]) => d >= monday && d <= sunday && m >= p.goal).length,
    }))
    .sort((a, b) => b.minutes - a.minutes || b.days - a.days)
    .map((r) => ({ ...r, text: `**${escapeMd(r.name)}** ${duration(r.minutes)}${change(r.minutes, r.before)} · 공부한 날 ${r.days}일${r.goals === undefined ? "" : ` · 목표 달성 ${r.goals}일`}` }));
  const full = rows.map((r) => `${r.text}\n${r.strip}`).join("\n\n");
  return {
    embeds: [{
      title: `지난주 결과 (${label(monday)} ~ ${label(sunday)})`,
      description: full.length <= MAX_TEXT ? full : lines(rows.map((r) => `${r.plain} ${r.text}`)),
      color: COLOR,
      footer: { text: "공부시간 많은 순 · 잔디는 월요일부터 일요일" },
    }],
  };
}

/** 오늘 공부한 시간. 목표가 있으면 "1시간 / 3시간"처럼 보여준다. */
function progress({ minutes, goal }, day) {
  const studied = minutes.get(day) ?? 0;
  return goal ? `${duration(studied)} / ${duration(goal)}${studied >= goal ? " ✅" : ""}` : duration(studied);
}

const PER_CARD = 24; // 임베드 하나에 필드는 25개까지. 3칸씩 맞추고 한 자리는 디데이에 쓴다.
const MAX_CARDS = 5500; // 한 메시지의 임베드 글자 수는 다 합쳐서 6000자까지

/** 한 사람 칸. 필드를 inline으로 두면 디스코드가 한 줄에 3칸씩 놓는다. */
function cell(p, today, open) {
  const minutes = p.minutes.get(today) ?? 0;
  const time = minutes ? `${duration(minutes)}${p.goal && minutes >= p.goal ? " ✅" : ""}` : open ? "아직" : "쉰 날";
  const icon = !open ? "" : p.idle ? "⏸️ " : p.studying ? "🔥 " : "💤 ";
  return { name: icon + escapeMd(p.name), value: open && p.idle ? `${time}\n화공·캠 꺼짐` : time, inline: true };
}

/** 공부 중인 사람, 많이 한 사람 순서로 보여준다. people: [{ name, studying?: 지금 공부 중인지, idle?: 방에 있지만 화면공유와 캠이 꺼졌는지, ...record }], ddays: [{ name, day }] */
export function board(people, today, open = true, ddays = []) {
  const now = (p) => (!open ? 0 : p.idle ? 1 : p.studying ? 2 : 0);
  const sorted = [...people].sort((a, b) => now(b) - now(a) || (b.minutes.get(today) ?? 0) - (a.minutes.get(today) ?? 0));
  const busy = people.filter((p) => now(p) === 2).length;
  const dday = ddays.slice(0, 10).map((d) => `**${ddayLabel(d.day, today)}** ${escapeMd(d.name)}`).join("\n");

  const cells = [];
  let room = MAX_CARDS - dday.length;
  for (const p of sorted) {
    const c = cell(p, today, open);
    room -= c.name.length + c.value.length;
    if (room < 0) break;
    cells.push(c);
  }
  const hidden = people.length - cells.length;
  if (cells.length > 3 && cells.length % 3 === 2) cells.push({ name: "\u200b", value: "\u200b", inline: true }); // 마지막 줄도 3칸으로 맞춘다.

  const embeds = [];
  for (let i = 0; i === 0 || i < cells.length; i += PER_CARD) embeds.push({ color: COLOR, fields: cells.slice(i, i + PER_CARD) });
  embeds[0].title = `${label(today)} ${busy ? `· ${busy}명 공부 중` : "공부"}`;
  if (!people.length) embeds[0].description = "아직 아무도 없어요. 아래 버튼을 눌러 참여해 보세요.";
  const last = embeds.at(-1);
  if (dday) last.fields.push({ name: "디데이", value: dday });
  const footer = [open && people.length && "🔥 공부 중 · 💤 쉬는 중", hidden && `외 ${hidden}명`].filter(Boolean).join(" · ");
  if (footer) last.footer = { text: footer };
  return {
    embeds,
    components: open
      ? [{ type: 1, components: [
          { type: 2, style: 3, label: "참여 · 내 기록", custom_id: "join" },
          { type: 2, style: 2, label: "방 만들기", custom_id: "room-new" },
        ] }]
      : [],
  };
}

export function receipt(record, today, headline) {
  const month = studyDays(record, `${today.slice(0, 7)}-01`, today);
  const sums = Object.entries(periods(today)).map(([name, since]) => `${name} ${duration(total(record, since, today))}`);
  return [
    headline,
    `**${streak(record, today)}일 연속** · 이번 달 ${month}일 공부`,
    `공부시간 ${sums.join(" · ")}`,
    record.goal ? `오늘 목표 ${progress(record, today)}` : "하루 목표는 `/목표`로 정할 수 있어요.",
    "",
    monthGrid(record, today),
  ].join("\n");
}
