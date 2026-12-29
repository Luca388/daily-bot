import test from "node:test";
import assert from "node:assert/strict";
import { weekChart } from "../src/chart.js";
import { decode } from "../src/png.js";

const GREEN = "54,179,100", GRAY = "107,112,128", WHITE = "242,243,245";
const draw = async (minutes, goal) => {
  const img = await decode(await weekChart({ minutes: new Map(Object.entries(minutes)), goal }, "2026-12-28", "2026-12-30"));
  /** i번째 요일 칸에서 그 색이 세로로 몇 줄인지. 막대 자리만 본다. */
  const height = (i, color) => {
    let n = 0;
    for (let y = 60; y < 296; y++)
      for (let x = 90 + i * 98; x < 188 + i * 98; x++)
        if (img.rgb.subarray((y * img.width + x) * 3, (y * img.width + x) * 3 + 3).join() === color) { n++; break; }
    return n;
  };
  return { ...img, height };
};

test("막대 높이가 공부시간에 비례하고 지난주는 회색이다", async () => {
  const c = await draw({ "2026-12-28": 120, "2026-12-29": 60, "2026-12-22": 30, "2026-12-14": 900 });
  assert.deepEqual([c.width, c.height(0, GREEN), c.height(1, GREEN), c.height(1, GRAY), c.height(2, GREEN)], [800, 220, 110, 55, 0]);
  assert.equal(c.height(0, WHITE), 0); // 목표가 없으면 선도 없다
});
test("목표가 있으면 선을 긋고, 두 주 모두 기록이 없으면 그리지 않는다", async () => {
  const c = await draw({ "2026-12-28": 60 }, 240);
  assert.equal(c.height(0, GREEN), 55);
  assert.equal(c.height(3, WHITE), 3);
  assert.equal(await weekChart({ minutes: new Map(), goal: 60 }, "2026-12-28", "2026-12-30"), null);
});
