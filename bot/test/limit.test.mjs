import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { allowed, minutesLeft, PER_HOUR } from "../src/limit.js";
import { onCommand as dday } from "../src/features/dday.js";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const HOUR = 3_600_000;

/** D1처럼 쓰는 메모리 DB. */
function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const prepare = (sql, args = {}) => ({
    bind: (...v) => prepare(sql, Object.fromEntries(v.map((x, i) => [`?${i + 1}`, x]))),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(args).changes) } }),
    all: async () => ({ results: db.prepare(sql).all(args) }),
    first: async () => db.prepare(sql).get(args) ?? null,
  });
  return { db, prepare, batch: (list) => Promise.all(list.map((q) => q.all())) };
}

test("한 시간에 정한 횟수까지만 받고, 사람마다 따로 세고, 다음 시간에 풀린다", async () => {
  const env = { DB: database() };
  for (let i = 0; i < PER_HOUR; i++) assert.ok(await allowed(env, "a", HOUR * 5 + i));
  assert.equal(await allowed(env, "a", HOUR * 6 - 1), false);
  assert.ok(await allowed(env, "b", HOUR * 5));
  assert.ok(await allowed(env, "a", HOUR * 6));
  assert.equal(env.DB.db.prepare("SELECT count FROM usage WHERE user_id = 'a'").get().count, 1);
});
test("세지 못하면 막지 않는다", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.ok(await allowed({ DB: { prepare: () => { throw new Error("no such table"); } } }, "a"));
});
test("남은 시간을 분으로 알려준다", () => {
  assert.equal(minutesLeft(HOUR * 5), 60);
  assert.equal(minutesLeft(HOUR * 6 - 1), 1);
});
test("서명된 요청이 한도를 넘으면 안내하고, 쓰던 글을 보내는 입력창은 막지 않는다. 스터디원이 아니면 참여부터 안내한다", async (t) => {
  const asked = t.mock.method(globalThis, "fetch", async () => Response.json([{ id: "R", name: "스터디원" }]));
  const { publicKey, privateKey } = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const hex = (b) => Buffer.from(b).toString("hex");
  const env = { DB: database(), GUILD_ID: "G", DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey("raw", publicKey)) };
  const send = async (it) => {
    const body = JSON.stringify({ guild_id: "G", member: { user: { id: "a" }, roles: ["R"] }, ...it });
    const sig = await crypto.subtle.sign("Ed25519", privateKey, new TextEncoder().encode(`1${body}`));
    const headers = { "x-signature-ed25519": hex(sig), "x-signature-timestamp": "1" };
    return (await (await worker.fetch(new Request("https://x", { method: "POST", body, headers }), env, {})).json()).data.content;
  };
  const command = { type: 2, data: { name: "디데이", options: [{ type: 1, name: "목록" }] } };
  assert.match(await send(command), /디데이가 없어요/);
  const outsider = { member: { user: { id: "b" }, roles: [] } };
  for (const name of ["내기록", "순위", "목표", "디데이"]) assert.match(await send({ type: 2, data: { name }, ...outsider }), /스터디원만/);
  assert.equal(asked.mock.callCount(), 1); // 역할은 한 번만 묻고 기억한다.
  env.DB.db.prepare("UPDATE usage SET count = ?").run(PER_HOUR);
  assert.match(await send(command), /너무 많이/);
  assert.match(await send({ type: 5, data: { custom_id: "없는창" } }), /모르는 요청/);
});
test("디데이 목록은 가까운 날부터 보이고, 다른 해만 연도를 붙인다", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-03T12:00:00+09:00"));
  const env = { DB: database() };
  env.DB.db.exec("INSERT INTO members VALUES ('1', '가', '2026-12-01'); INSERT INTO user_ddays VALUES ('2', '수능', '2028-11-16'), ('1', '기사', '2027-03-14'), ('', '예전', '2027-03-15'), ('1', '지난 시험', '2027-01-02')");
  const { data } = await (await dday.디데이({ data: { options: [{ type: 1, name: "목록" }] } }, env, {})).json();
  assert.equal(data.embeds[0].description, "**D-70** 기사 · 3월 14일 · 가\n**D-71** 예전 · 3월 15일\n**D-683** 수능 · 2028년 11월 16일 · <@2>");
  assert.equal(data.flags, 64);
});
test("매분 확인하는 오늘 기록은 색인으로 찾는다", () => {
  const plan = database().db.prepare("EXPLAIN QUERY PLAN SELECT user_id FROM study WHERE day = '2026-12-29' AND last_tick = 1").all();
  assert.match(plan[0].detail, /USING INDEX study_day/);
});
