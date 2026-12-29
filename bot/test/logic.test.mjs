import test from "node:test";
import assert from "node:assert/strict";
import { duration, level, periods, total, kst, streak, monthGrid, board, ddayLabel, parseDay, weekly } from "../src/logic.js";

const rec = (minutes = {}) => ({ minutes: new Map(Object.entries(minutes)) });

test("날짜는 한국 시간 자정에 바뀐다", () => {
  assert.deepEqual(kst(Date.parse("2026-12-29T14:59:00Z")), { day: "2026-12-29", time: "23:59" });
  assert.deepEqual(kst(Date.parse("2026-12-29T15:00:00Z")), { day: "2026-12-30", time: "00:00" });
});
test("연속은 해를 넘겨도 이어지고, 오늘 안 했다고 끊기지 않지만 10분 미만은 안 센다", () => {
  const r = rec({ "2026-12-29": 9, "2026-12-30": 10, "2026-12-31": 60, "2027-01-01": 20 });
  assert.equal(streak(r, "2027-01-01"), 3);
  assert.equal(streak(r, "2027-01-02"), 3);
  assert.equal(streak(r, "2027-01-03"), 0);
});
test("사람이 많으면 주간 결과는 한 줄씩 보여주고, 그래도 넘치면 빠진 사람 수를 적는다", () => {
  const cells = Array.from({ length: 6 }, (_, i) => `<:grass_${i}:1587389210376020008>`); // 실제 봇 이모지 길이
  const show = (n) => {
    const people = Array.from({ length: n }, (_, i) => ({ name: `바위너구리${i}`, goal: 60, ...rec({ "2026-12-21": 3000, "2026-12-28": 70 }) }));
    const { description } = weekly(people, "2027-01-03", cells).embeds[0];
    assert.ok(description.length <= 4096);
    return description.split("\n");
  };
  assert.ok(show(2)[1].startsWith(cells[2]));
  assert.equal(show(40).length, 40);
  assert.ok(show(40)[39].startsWith("🟩⬜⬜⬜⬜⬜⬜ **바위너구리39**"));
  assert.match(show(300).at(-1), /^… 외 \d+명$/);
});
test("달력은 7칸씩이고 이번 달 날짜 수가 맞는다", () => {
  const g = monthGrid(rec({ "2026-12-01": 30 }), "2026-12-31").split("\n");
  assert.ok(g.every((r) => [...r].length === 7));
  assert.equal([...g.join("")].filter((c) => c === "🟩" || c === "⬜").length, 31);
  assert.equal([...g[0]][2], "🟩"); // 2026-12-01은 화요일
  assert.equal(monthGrid(rec(), "2026-02-28").split("\n").length, 4); // 일요일에 시작하는 28일
});
test("현황판은 공부 중, 많이 한 순서이고, 지난 판에는 버튼과 상태가 없다", () => {
  const d = "2026-12-29";
  const people = [
    { name: "가", goal: 60, ...rec({ [d]: 60 }) },
    { name: "나", studying: true, goal: 180, ...rec({ [d]: 70 }) },
    { name: "다", ...rec() },
    { name: "라", idle: true, studying: true, ...rec({ [d]: 20 }) },
    { name: "마_", studying: true, ...rec({ [d]: 90 }) },
  ];
  const show = (open) => board(people, d, open).embeds[0].fields.map((f) => `${f.name}|${f.value}`);
  assert.deepEqual(show(true), ["🔥 마\\_|1시간 30분", "🔥 나|1시간 10분", "⏸️ 라|20분\n화공·캠 꺼짐", "💤 가|1시간 ✅", "💤 다|아직", "\u200b|\u200b"]);
  assert.deepEqual(show(false).slice(0, 5), ["마\\_|1시간 30분", "나|1시간 10분", "가|1시간 ✅", "라|20분", "다|쉰 날"]);
  assert.equal(board(people, d).embeds[0].title, "12월 29일 · 2명 공부 중");
  const closed = board(people, d, false);
  assert.equal(closed.embeds[0].title, "12월 29일 공부");
  assert.equal(closed.embeds[0].footer, undefined);
  assert.equal(closed.components.length, 0);
  assert.match(board([], d).embeds[0].description, /아직 아무도/);
});
test("사람이 많아도 디스코드 제한을 넘지 않는다", () => {
  const ddays = Array.from({ length: 10 }, (_, i) => ({ name: "시험".repeat(20) + i, day: "2027-01-01" }));
  for (const n of [1, 2, 24, 25, 26, 40, 300]) {
    const people = Array.from({ length: n }, (_, i) => ({ name: "_".repeat(29) + i, idle: true, ...rec({ "2026-12-29": 605 }) }));
    const { embeds } = board(people, "2026-12-29", true, ddays);
    const shown = embeds.flatMap((e) => e.fields).filter((f) => f.inline && f.name !== "\u200b").length;
    const size = embeds.reduce((sum, e) => sum + (e.title ?? "").length + (e.footer?.text ?? "").length + e.fields.reduce((t, f) => t + f.name.length + f.value.length, 0), 0);
    assert.ok(size <= 6000 && embeds.length <= 10, `${n}명 ${size}자`);
    assert.ok(embeds.every((e) => e.fields.length <= 25));
    if (n <= 40) assert.equal(shown, n);
    else assert.match(embeds.at(-1).footer.text, new RegExp(`외 ${n - shown}명`));
  }
});
test("디데이 표시와 날짜 읽기", () => {
  assert.equal(ddayLabel("2027-01-01", "2026-12-29"), "D-3");
  assert.equal(ddayLabel("2026-12-29", "2026-12-29"), "D-DAY");
  assert.equal(parseDay("2027.3.4"), "2027-03-04");
  assert.equal(parseDay("2027-02-30"), null);
  assert.equal(parseDay("내일"), null);
});
test("공부시간만큼 진해진다", () => {
  const d = "2026-12-29";
  for (const [m, want] of [[0, 0], [9, 0], [10, 1], [59, 1], [60, 2], [179, 2], [180, 3], [300, 4], [900, 4]])
    assert.equal(level(rec({ [d]: m }), d), want, `${m}분`);
});
test("한 주는 월요일에 시작하고 기간별로 더한다", () => {
  assert.equal(periods("2026-12-29")["이번 주"], "2026-12-28"); // 화요일
  assert.equal(periods("2026-12-27")["이번 주"], "2026-12-21"); // 일요일
  const r = rec({ "2026-12-27": 30, "2026-12-28": 60, "2026-12-29": 5 });
  assert.equal(total(r, "2026-12-28", "2026-12-29"), 65);
  assert.deepEqual([0, 5, 60, 130].map(duration), ["0분", "5분", "1시간", "2시간 10분"]);
});
test("주간 결과에 전주보다 얼마나 늘고 줄었는지 보이고, 전주 기록이 없으면 안 보인다", () => {
  const show = (before, now) => weekly([{ name: "가", ...rec({ "2026-12-20": 999, ...before, "2026-12-28": now }) }], "2027-01-03").embeds[0].description.split(" · ")[0];
  assert.equal(show({ "2026-12-21": 60, "2026-12-27": 30 }, 220), "**가** 3시간 40분 (전주보다 +2시간 10분)");
  assert.equal(show({ "2026-12-27": 90 }, 30), "**가** 30분 (전주보다 -1시간)");
  assert.equal(show({ "2026-12-27": 90 }, 90), "**가** 1시간 30분 (전주와 같음)");
  assert.equal(show({}, 90), "**가** 1시간 30분");
});
test("주간 결과는 월~일만 세고 공부시간이 많은 순이다", () => {
  const people = [
    { name: "가", ...rec({ "2026-12-27": 500, "2026-12-28": 30, "2027-01-03": 5, "2027-01-04": 500 }) },
    { name: "나", goal: 60, ...rec({ "2027-01-01": 70 }) },
    { name: "다", ...rec() },
  ];
  const { title, description } = weekly(people, "2027-01-03").embeds[0];
  assert.equal(title, "지난주 결과 (12월 28일 ~ 1월 3일)");
  assert.deepEqual(description.split("\n\n"), [
    "**나** 1시간 10분 · 공부한 날 1일 · 목표 달성 1일\n⬜⬜⬜⬜🟩⬜⬜",
    "**가** 35분 (전주보다 -7시간 45분) · 공부한 날 1일\n🟩⬜⬜⬜⬜⬜⬜",
    "**다** 0분 · 공부한 날 0일\n⬜⬜⬜⬜⬜⬜⬜",
  ]);
});
