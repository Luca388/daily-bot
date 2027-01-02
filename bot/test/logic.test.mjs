import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { duration, level, periods, total, kst, streak, monthGrid, board, ddayLabel, parseDay, ranking, receipt, sortBoard, standing, rankBySum, weekly } from "../src/logic.js";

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
    return [texts(inside(board([p], d)))[1].split(" · ").at(-1), texts(inside(receipt(p, d, "")))[0].split("\n").at(-1)];
  };
  assert.deepEqual(show(119), ["목표 2시간 99%", "목표 2시간까지 1분 남았어요"]);
  assert.deepEqual(show(120), ["목표 2시간 ✅", "목표 2시간 달성 ✅"]);
  assert.deepEqual(show(300), ["목표 2시간 ✅", "목표 2시간 달성 ✅"]);
});
test("사람이 많아도 디스코드 제한을 넘지 않는다", () => {
  const d = "2026-12-29";
  const count = (list) => list.reduce((n, c) => n + 1 + count(c.components ?? []) + (c.accessory ? 1 : 0), 0);
  const ddays = Array.from({ length: 10 }, (_, i) => ({ user_id: `${i}`, name: "시험".repeat(25) + i, day: "2027-01-01" }));
  for (const n of [1, 6, 7, 10, 11, 40, 300]) {
    const people = Array.from({ length: n }, (_, i) => ({ id: `${i}`, name: "_".repeat(29) + i, idle: true, goal: 600, picture: i < 10 && "a.png", ...rec({ [d]: 605 }) }));
    const b = board(people, d, true, ddays);
    const all = texts(b.components);
    assert.ok(count(b.components) <= 40, `${n}명 요소 ${count(b.components)}개`);
    assert.ok(all.join("").length <= 4000, `${n}명 ${all.join("").length}자`);
    const hidden = Number(all.join("\n").match(/외 (\d+)명/)?.[1] ?? 0);
    assert.equal(all.join("\n").match(/10시간 5분/g).length + hidden, n);
    if (n <= 30) assert.equal(hidden, 0);
  }
});
test("디데이는 넣은 사람의 카드에 붙고, 카드가 없으면 아래에 이름과 같이 나온다", () => {
  const d = "2026-12-29";
  const people = [{ id: "1", name: "가", picture: "a.png", ...rec({ [d]: 60 }) }, { id: "2", name: "나", ...rec() }];
  const all = texts(inside(board(people, d, false, [["1", "기사"], ["2", "수능"], ["", "예전"], ["9", "토익"]].map(([user_id, name]) => ({ user_id, name, day: "2027-01-01" })))));
  assert.deepEqual(all.slice(1), ["**가**\n### 1시간\n**D-3** 기사", "-# 쉰 날: 나", "**D-3** 수능 · 나\n**D-3** 예전\n**D-3** 토익 · <@9>"]);
});
test("배너는 상황에 맞게 바뀌고, 그 그림 파일이 있다", () => {
  const d = "2026-12-29";
  const name = (b) => {
    const url = inside(b)[0].items?.[0].media.url;
    if (url) assert.ok(existsSync(new URL(`../images/${url.split("/").at(-1)}`, import.meta.url)), url);
    return url?.split("/").at(-1);
  };
  const p = (minutes, extra) => ({ id: "1", name: "가", goal: 60, ...rec(minutes ? { [d]: minutes } : {}), ...extra });
  const see = (people, open) => name(board(people, d, open));
  assert.equal(see([]), "board-sleep.png");
  assert.equal(see([p(0)]), "board-sleep.png");
  assert.equal(see([p(0, { studying: true })]), "board-study.png");
  assert.equal(see([p(30), p(0)]), "board-rest.png");
  assert.equal(see([p(60), p(59)]), "board-rest.png");
  assert.equal(see([p(60), p(0, { goal: undefined })]), "board-goal.png"); // 목표가 없는 사람은 안 센다
  assert.equal(see([p(60)], false), "board-goal.png");
  assert.equal(see([p(30)], false), undefined);
  assert.deepEqual([0, 30, 60].map((m) => name(receipt(p(m), d, ""))), ["me-none.png", "me-some.png", "me-goal.png"]);
  assert.equal(name(receipt(p(900, { goal: undefined }), d, "")), "me-some.png");
  assert.equal(name(weekly(week([p(30)]), "2027-01-03")), "week.png");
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
const week = (people) => ranking(people, "2027-01-03").map((r, i) => ({ ...r, picture: `face${i}.png` }));

test("주간 순위는 월~일만 세고, 시간이 같으면 같은 순위이고, 쉰 사람은 순위가 없다", () => {
  const rows = ranking([["가", 30], ["나", 90], ["다", 90], ["라", 0]].map(([name, m]) =>
    ({ name, ...rec({ "2026-12-27": 500, "2026-12-28": m, "2027-01-04": 500 }) })), "2027-01-03");
  assert.deepEqual(rows.map((r) => [r.name, r.rank, r.sum]), [["나", 1, 90], ["다", 1, 90], ["가", 3, 30], ["라", undefined, 0]]);
});
test("주간 결과에 순위와 전주와의 차이, 눈에 띄는 기록이 보인다", () => {
  const all = texts(inside(weekly(week([
    { name: "가", goal: 60, ...rec({ "2026-12-21": 60, "2026-12-28": 100, "2026-12-29": 90 }) },
    { name: "나", ...rec({ "2026-12-27": 90, "2026-12-30": 90 }) },
    { name: "다", ...rec({ "2026-12-31": 30 }) },
    { name: "라_", ...rec() },
  ]), "2027-01-03")));
  assert.deepEqual(all, [
    "### 12월 28일 ~ 1월 3일 결과",
    "**🥇 1위 가**\n### 3시간 10분\n🟩🟩⬜⬜⬜⬜⬜\n-# 전주보다 +2시간 10분 · 공부한 날 2일 · 목표 달성 2일",
    "**🥈 2위 나**\n### 1시간 30분\n⬜⬜🟩⬜⬜⬜⬜\n-# 전주와 같음 · 공부한 날 1일",
    "**🥉 3위 다**\n### 30분\n⬜⬜⬜🟩⬜⬜⬜\n-# 공부한 날 1일",
    "-# 쉰 사람: 라\\_",
    "🔥 하루 최고 기록 **가** 1시간 40분\n📈 제일 많이 늘었어요 **가** +2시간 10분\n🎯 목표를 제일 많이 채웠어요 **가** 2일\n⏱️ 다 같이 공부한 시간 **5시간 10분**",
  ]);
});
test("사람이 많아도 주간 결과가 디스코드 제한을 넘지 않는다", () => {
  const count = (list) => list.reduce((n, c) => n + 1 + count(c.components ?? []) + (c.accessory ? 1 : 0) + (c.items?.length ?? 0), 0);
  for (const n of [1, 6, 7, 10, 11, 300]) {
    const people = Array.from({ length: n }, (_, i) => ({ name: "_".repeat(32), goal: 60, ...rec({ "2026-12-21": 3000, "2026-12-28": 70 + i }) }));
    const rows = week(people).map((r, i) => (i < 5 ? { ...r, bar: `bar${i}.png` } : { ...r, picture: undefined }));
    const b = weekly(rows, "2027-01-03");
    assert.ok(count(b.components) <= 40, `${n}명 요소 ${count(b.components)}`);
    assert.ok(texts(inside(b)).join("").length <= 4000, `${n}명 글자`);
    if (n === 300) assert.match(texts(inside(b)).at(-2), /… 외 \d+명$/);
  }
});
test("순위에 내 자리와 바로 앞사람과의 차이, 이름 아래 막대가 보인다", () => {
  const see = (sums, id, bars) => inside(standing(rankBySum(sums.map((sum, i) => ({ id: `${i}`, name: `${i}번`, sum }))).filter((r) => r.rank), id, "이번 주", bars));
  const summary = (...a) => see(...a)[0].content.split("\n")[1];
  const view = see([100, 30, 90, 20], "1", ["bar0.png", "bar1.png"]);
  assert.deepEqual(view.slice(2, 7).map((c) => c.content ?? c.items[0].media.url), [
    "🥇 **0번** 1시간 40분", "attachment://bar0.png", "🥈 **2번** 1시간 30분", "attachment://bar1.png", "🥉 **1번** 30분 ← 나\n4위 **3번** 20분"]);
  assert.equal(view[0].content, "### 이번 주 공부시간\n지금 3위예요. 2위까지 1시간 남았어요 🔥");
  assert.deepEqual(view.at(-1).components.map((b) => [b.custom_id, b.disabled]), [["rank:오늘", false], ["rank:이번 주", true], ["rank:이번 달", false]]);
  assert.equal(summary([100, 30], "0"), "지금 1위예요. 2위와 1시간 10분 차이예요 🔥");
  assert.equal(summary([100, 100, 30], "1"), "지금 공동 1위예요. 3위와 1시간 10분 차이예요 🔥");
  assert.equal(summary([100], "0"), "지금 1위예요 🔥");
  assert.match(summary([100, 0], "1"), /아직 기록이 없어요/);
  assert.match(summary([0], "0"), /아직 공부한 사람이 없어요/);
  const many = see(Array.from({ length: 30 }, (_, i) => 100 - i), "24")[2].content.split("\n");
  assert.deepEqual(many.slice(20, 22), ["…", "25위 **24번** 1시간 16분 ← 나"]);
});
