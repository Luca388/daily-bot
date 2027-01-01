import test from "node:test";
import assert from "node:assert/strict";
import { duration, level, periods, total, kst, streak, monthGrid, board, ddayLabel, parseDay, receipt, sortBoard, weekly } from "../src/logic.js";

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
  assert.ok(show(40)[39].startsWith("🟩⬜⬜⬜⬜⬜⬜ **1위 바위너구리39**"));
  assert.match(show(300).at(-1), /^… 외 \d+명$/);
});
test("달력은 7칸씩이고 이번 달 날짜 수가 맞는다", () => {
  const g = monthGrid(rec({ "2026-12-01": 30 }), "2026-12-31").split("\n");
  assert.ok(g.every((r) => [...r].length === 7));
  assert.equal([...g.join("")].filter((c) => c === "🟩" || c === "⬜").length, 31);
  assert.equal([...g[0]][2], "🟩"); // 2026-12-01은 화요일
  assert.equal(monthGrid(rec({ "2027-01-01": 30 }), "2027-01-01").split("\n").slice(0, 2).join(), "⬛⬛⬛⬛⬛🟩⬜,⬜⬜⬜⬜⬜⬜⬜"); // 1일에도 한 달이 다 보인다
  assert.equal(monthGrid(rec(), "2026-02-28").split("\n").length, 4); // 일요일에 시작하는 28일
});
const inside = (b) => b.components[0].components;
const texts = (list) => list.flatMap((c) => (c.content ? [c.content] : texts(c.components ?? [])));

test("현황판은 공부 중, 많이 한 순서로 사진과 함께 보이고, 사진이 없으면 글자로 보인다", () => {
  const d = "2026-12-29";
  const people = [
    { name: "가", goal: 60, ...rec({ [d]: 60 }) },
    { name: "나", studying: true, goal: 180, ...rec({ [d]: 70 }) },
    { name: "다", ...rec() },
    { name: "라", idle: true, studying: true, ...rec({ [d]: 20 }) },
    { name: "마_", studying: true, ...rec({ [d]: 90 }) },
  ];
  const sorted = sortBoard(people, d);
  assert.deepEqual(sorted.map((p) => p.name), ["마_", "나", "라", "가", "다"]);
  assert.deepEqual(sortBoard(people, d, false).map((p) => p.name), ["마_", "나", "가", "라", "다"]);

  for (const p of sorted.slice(0, 3)) p.picture = `${p.name}.png`;
  const open = board(sorted, d);
  assert.deepEqual(texts(inside(open)), [
    "## 12월 29일 · 2명 공부 중",
    "**마\\_**\n### 1시간 30분\n-# 🔥 공부 중",
    "**나**\n### 1시간 10분\n-# 🔥 공부 중 · 목표 3시간 38%",
    "**라**\n### 20분\n-# ⏸️ 화공·캠 꺼짐",
    "💤 **가** 1시간 ✅\n-# 아직: 다",
  ]);
  assert.equal(inside(open).find((c) => c.type === 9).accessory.media.url, "attachment://마_.png");
  assert.equal(inside(open).at(-1).type, 1);

  const closed = inside(board(sorted, d, false));
  assert.deepEqual(texts(closed).filter((t) => t.includes("나") || t.includes("다") || t.includes("##")).slice(0, 1), ["## 12월 29일 공부"]);
  assert.ok(texts(closed).includes("**나**\n### 1시간 10분\n-# 목표 3시간 38%"));
  assert.ok(texts(closed).includes("**가** 1시간 ✅\n-# 쉰 날: 다"));
  assert.ok(!closed.some((c) => c.type === 1));
  assert.match(texts(inside(board([], d)))[1], /아직 아무도/);
});
test("목표를 넘겨도 100%를 넘게 보이지 않는다", () => {
  const d = "2026-12-29";
  const show = (minutes) => {
    const p = { name: "가", goal: 120, picture: "a.png", ...rec({ [d]: minutes }) };
    return [texts(inside(board([p], d)))[1].split(" · ").at(-1), receipt(p, d, "").embeds[0].description.split("\n").at(-1)];
  };
  assert.deepEqual(show(119), ["목표 2시간 99%", "오늘 목표 1시간 59분 / 2시간"]);
  assert.deepEqual(show(120), ["목표 2시간 ✅", "오늘 목표 2시간 ✅"]);
  assert.deepEqual(show(300), ["목표 2시간 ✅", "오늘 목표 2시간 ✅"]);
});
test("사람이 많아도 디스코드 제한을 넘지 않는다", () => {
  const d = "2026-12-29";
  const count = (list) => list.reduce((n, c) => n + 1 + count(c.components ?? []) + (c.accessory ? 1 : 0), 0);
  const ddays = Array.from({ length: 10 }, (_, i) => ({ name: "시험".repeat(25) + i, day: "2027-01-01" }));
  for (const n of [1, 6, 7, 10, 11, 40, 300]) {
    const people = Array.from({ length: n }, (_, i) => ({ name: "_".repeat(29) + i, idle: true, goal: 600, picture: i < 10 && "a.png", ...rec({ [d]: 605 }) }));
    const b = board(people, d, true, ddays);
    const all = texts(b.components);
    assert.ok(count(b.components) <= 40, `${n}명 요소 ${count(b.components)}개`);
    assert.ok(all.join("").length <= 4000, `${n}명 ${all.join("").length}자`);
    const hidden = Number(all.join("\n").match(/외 (\d+)명/)?.[1] ?? 0);
    assert.equal(all.join("\n").match(/10시간 5분/g).length + hidden, n);
    if (n <= 30) assert.equal(hidden, 0);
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
  assert.equal(show({ "2026-12-21": 60, "2026-12-27": 30 }, 220), "**1위 가** 3시간 40분 (전주보다 +2시간 10분)");
  assert.equal(show({ "2026-12-27": 90 }, 30), "**1위 가** 30분 (전주보다 -1시간)");
  assert.equal(show({ "2026-12-27": 90 }, 90), "**1위 가** 1시간 30분 (전주와 같음)");
  assert.equal(show({}, 90), "**1위 가** 1시간 30분");
});
test("주간 결과는 시간이 같으면 같은 순위다", () => {
  const people = [["가", 30], ["나", 90], ["다", 90], ["라", 0]].map(([name, m]) => ({ name, ...rec({ "2026-12-28": m }) }));
  const names = weekly(people, "2027-01-03").embeds[0].description.split("\n\n").map((r) => r.split("**")[1]);
  assert.deepEqual(names, ["1위 나", "1위 다", "3위 가", "라"]);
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
    "**1위 나** 1시간 10분 · 공부한 날 1일 · 목표 달성 1일\n⬜⬜⬜⬜🟩⬜⬜",
    "**2위 가** 35분 (전주보다 -7시간 45분) · 공부한 날 1일\n🟩⬜⬜⬜⬜⬜⬜",
    "**다** 0분 · 공부한 날 0일\n⬜⬜⬜⬜⬜⬜⬜",
  ]);
});
