// 날짜 계산과 화면 구성. 네트워크나 DB를 쓰지 않는다.
import { COLOR, escapeMd } from "./discord.js";
import custom from "./emojis.js";

// 0: 공부 안 한 날, 1: 10분, 2: 1시간, 3: 3시간, 4: 5시간 이상, 5: 빈칸
const CELLS = custom.length === 6 ? custom : ["⬜", "🟩", "🟩", "🟩", "🟩", "⬛"];
const BLANK = 5;
export const LEVEL_MINUTES = [10, 60, 180, 300]; // 첫 값을 넘기면 공부한 날로 친다.
export const BOARD_DAYS = 14;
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

/** from부터 step일씩 옮겨 가며 잔디를 한 줄로 잇는다. */
export function strip(record, from, length, step) {
  let out = "";
  for (let i = 0; i < length; i++) out += CELLS[level(record, addDays(from, i * step))];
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

/** 임베드 본문 제한(4096자)을 넘지 않게 잘라서 잇는다. */
function fit(blocks) {
  let out = "";
  for (const block of blocks) {
    if (out.length + block.length > 4000) { out += "…"; break; }
    out += block + "\n\n";
  }
  return out.trim();
}

/** 일요일로 끝나는 한 주의 결과. 공부시간이 많은 사람부터. */
export function weekly(people, sunday) {
  const monday = addDays(sunday, -6);
  const rows = people
    .map((p) => ({
      name: p.name,
      strip: strip(p, monday, 7, 1),
      minutes: total(p, monday, sunday),
      days: studyDays(p, monday, sunday),
      goals: p.goal && [...p.minutes].filter(([d, m]) => d >= monday && d <= sunday && m >= p.goal).length,
    }))
    .sort((a, b) => b.minutes - a.minutes || b.days - a.days);
  return {
    embeds: [{
      title: `지난주 결과 (${label(monday)} ~ ${label(sunday)})`,
      description: fit(rows.map((r) => `**${escapeMd(r.name)}** ${duration(r.minutes)} · 공부한 날 ${r.days}일${r.goals === undefined ? "" : ` · 목표 달성 ${r.goals}일`}\n${r.strip}`)),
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

/** people: [{ name, studying?: 지금 공부 중인지, idle?: 방에 있지만 화면공유와 캠이 꺼졌는지, ...record }], ddays: [{ name, day }] */
export function board(people, today, open = true, ddays = []) {
  const blocks = people.map((p) => {
    const n = streak(p, today);
    const status = [
      open && (p.idle ? "⏸️ 화공·캠 꺼짐" : p.studying && "🟢 공부 중"),
      p.minutes.get(today) || p.goal || (open && p.idle) ? progress(p, today) : open ? "아직" : "쉰 날",
      n > 1 && `${n}일 연속`,
    ].filter(Boolean).join(" · ");
    return `**${escapeMd(p.name)}** ${status}\n${strip(p, today, BOARD_DAYS, -1)}`;
  });
  return {
    embeds: [{
      title: `${label(today)} 공부`,
      description: fit(blocks) || "아직 아무도 없어요. 아래 버튼을 눌러 참여해 보세요.",
      color: COLOR,
      fields: ddays.length
        ? [{ name: "디데이", value: ddays.slice(0, 10).map((d) => `**${ddayLabel(d.day, today)}** ${escapeMd(d.name)}`).join("\n") }]
        : [],
      footer: { text: `왼쪽 끝이 ${open ? "오늘" : label(today)} · 최근 ${BOARD_DAYS}일` },
    }],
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
