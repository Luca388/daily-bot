import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { records } from "../src/features/board.js";
import { onCommand, onTick } from "../src/features/study.js";
import { addDays, kst } from "../src/logic.js";

/** 메모리에 만든 진짜 SQLite를 D1처럼 쓴다. */
function open() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const prepare = (sql, args = []) => {
    const named = Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => sql.includes(k)));
    return {
      bind: (...v) => prepare(sql, v),
      all: async () => ({ results: db.prepare(sql).all(named) }),
      first: async () => db.prepare(sql).get(named) ?? null,
      run: async () => ({ meta: { changes: db.prepare(sql).run(named).changes } }),
    };
  };
  const DB = { prepare, batch: (list) => Promise.all(list.map((s) => s.all())) };
  return { db, env: { DB, GUILD_ID: "G", CHANNEL_ID: "C", STUDY_CHANNEL_ID: "S" } };
}

test("화면을 켠 사람만 1분씩 쌓이고, 같은 분은 두 번 세지 않는다", async () => {
  const { db, env } = open();
  db.exec("INSERT INTO members VALUES ('1', '가', '2026-12-01'), ('2', '나', '2026-12-01'), ('3', '다', '2026-12-01')");
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => (url.endsWith("/3") ? Response.json({}, { status: 404 }) : Response.json({ channel_id: "S", self_stream: url.endsWith("/1") }));
  const now = Date.parse("2026-12-30T03:01:00Z");
  try {
    for (const t of [now, now, now + 60_000]) await onTick(env, t);
  } finally { globalThis.fetch = real; }
  assert.deepEqual(db.prepare("SELECT user_id, day, minutes, last_tick FROM study").all().map((r) => Object.values(r)), [["1", "2026-12-30", 2, now / 60_000 + 1]]);
  assert.deepEqual(db.prepare("SELECT user_id, last_tick FROM idle").all().map((r) => Object.values(r)), [["2", now / 60_000 + 1]]);
});
test("기록은 달라고 한 사람과 날짜만 읽고, 순위는 고른 기간만 더한다", async () => {
  const { db, env } = open();
  const { day } = kst();
  db.exec(`INSERT INTO members VALUES ('1', '가', '2026-01-01'), ('2', '나', '2026-01-01');
    INSERT INTO study VALUES ('1', '${day}', 30, 1), ('1', '${addDays(day, -40)}', 500, 1), ('2', '${day}', 50, 1)`);
  const read = async (...args) => [...(await records(env, day, ...args)).values()].map((p) => [p.name, p.minutes.size]);
  assert.deepEqual(await read(day), [["가", 1], ["나", 1]]);
  assert.deepEqual(await read(addDays(day, -365), "1"), [["가", 2]]);
  const res = await onCommand.순위({ data: { options: [{ name: "기간", value: "이번 달" }] } }, env);
  assert.equal((await res.json()).data.embeds[0].description, "1. **나** 50분\n2. **가** 30분");
});
test("음성방에 있는 사람이 닉네임을 바꾸면 이름과 현황판이 바뀌고, 그대로면 아무것도 안 한다", async () => {
  const { db, env } = open();
  const now = Math.floor(Date.now() / 600_000) * 600_000 + 60_000; // 10분마다 고치는 때를 피한다.
  const { day } = kst(); // 현황판은 실제 오늘 것을 고친다.
  db.exec(`INSERT INTO members VALUES ('1', '옛이름', '${day}'), ('2', '밖에있음', '${day}');
    INSERT INTO faces VALUES ('1', '', 'x'); INSERT INTO boards VALUES ('${day}', 'm')`);

  const real = globalThis.fetch;
  const patches = [];
  let member = { nick: null, user: { avatar: null, global_name: "새이름", username: "u" } };
  globalThis.fetch = async (url, { method }) => {
    if (method === "PATCH") { patches.push(url); return Response.json({}); }
    if (url.endsWith("/2")) return Response.json({}, { status: 404 });
    return Response.json({ channel_id: "다른방", member });
  };
  const names = () => db.prepare("SELECT name FROM members ORDER BY user_id").all().map((r) => r.name);
  try {
    await onTick(env, now);
    assert.deepEqual([names(), patches.length], [["새이름", "밖에있음"], 1]);
    await onTick(env, now + 60_000);
    assert.equal(patches.length, 1);
    member = { ...member, nick: "서버별명" };
    await onTick(env, now + 120_000);
    assert.deepEqual([names(), patches.length], [["서버별명", "밖에있음"], 2]);
    member = undefined; // 이름을 못 받으면 그대로 둔다.
    await onTick(env, now + 180_000);
    assert.deepEqual([names(), patches.length], [["서버별명", "밖에있음"], 2]);
  } finally { globalThis.fetch = real; }
});
