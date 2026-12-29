import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { onTick } from "../src/features/study.js";
import { kst } from "../src/logic.js";

test("음성방에 있는 사람이 닉네임을 바꾸면 이름과 현황판이 바뀌고, 그대로면 아무것도 안 한다", async () => {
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
  const env = { DB: { prepare, batch: (list) => Promise.all(list.map((s) => s.all())) }, GUILD_ID: "G", CHANNEL_ID: "C", STUDY_CHANNEL_ID: "S" };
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
