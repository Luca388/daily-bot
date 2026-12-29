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
test("현황판 잔디는 14칸이고 왼쪽 끝이 오늘이다", () => {
  const cells = [...board([{ name: "가", ...rec({ "2026-12-29": 10 }) }], "2026-12-29").embeds[0].description.split("\n")[1]];
  assert.equal(cells.length, 14);
  assert.equal(cells[0], "🟩");
  assert.equal(cells[1], "⬜");
});
test("달력은 7칸씩이고 이번 달 날짜 수가 맞는다", () => {
  const g = monthGrid(rec({ "2026-12-01": 30 }), "2026-12-31").split("\n");
  assert.ok(g.every((r) => [...r].length === 7));
  assert.equal([...g.join("")].filter((c) => c === "🟩" || c === "⬜").length, 31);
  assert.equal([...g[0]][2], "🟩"); // 2026-12-01은 화요일
  assert.equal(monthGrid(rec(), "2026-02-28").split("\n").length, 4); // 일요일에 시작하는 28일
});
test("현황판에 공부 중과 목표가 보이고, 지난 판에는 버튼과 공부 중이 없다", () => {
  const d = "2026-12-29";
  const people = [
    { name: "가", studying: true, goal: 180, ...rec({ [d]: 70 }) },
    { name: "나", goal: 60, ...rec({ [d]: 60 }) },
    { name: "다", ...rec({ [d]: 4 }) },
    { name: "라", ...rec() },
    { name: "마", goal: 90, ...rec() },
    { name: "바", idle: true, studying: true, ...rec({ [d]: 20 }) },
  ];
  const first = (open) => board(people, d, open).embeds[0].description.split("\n\n").map((b) => b.split("\n")[0]);
  assert.deepEqual(first(true), ["**가** 🟢 공부 중 · 1시간 10분 / 3시간", "**나** 1시간 / 1시간 ✅", "**다** 4분", "**라** 아직", "**마** 0분 / 1시간 30분", "**바** ⏸️ 화공·캠 꺼짐 · 20분"]);
  assert.equal(first(false)[0], "**가** 1시간 10분 / 3시간");
  assert.equal(first(false)[3], "**라** 쉰 날");
  assert.equal(board(people, d, false).components.length, 0);
});
test("사람이 많아도 임베드 제한을 넘지 않는다", () => {
  const people = Array.from({ length: 300 }, (_, i) => ({ name: `사람${i}`, ...rec() }));
  assert.ok(board(people, "2026-12-29").embeds[0].description.length <= 4096);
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
    "**가** 35분 · 공부한 날 1일\n🟩⬜⬜⬜⬜⬜⬜",
    "**다** 0분 · 공부한 날 0일\n⬜⬜⬜⬜⬜⬜⬜",
  ]);
});
