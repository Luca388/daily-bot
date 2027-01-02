import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { records, refreshBoard } from "../src/features/board.js";
import { onButton, onCommand as commands, onModal } from "../src/features/index.js";
import { onCommand, onTick } from "../src/features/study.js";
import { onTick as postWeekly } from "../src/features/weekly.js";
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
  const real = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, { body }) => { sent.push(JSON.parse(body.get?.("payload_json") ?? body)); return Response.json({}); };
  const it = { token: "t", member: { user: { id: "1" } }, data: { options: [{ name: "기간", value: "이번 달" }] } };
  let work;
  const ctx = { waitUntil: (p) => { work = p; } };
  try {
    assert.deepEqual(await (await onCommand.순위(it, env, ctx)).json(), { type: 5, data: { flags: 64 } }); // 친 사람에게만 보인다
    await work;
    assert.deepEqual(await (await onButton.rank(it, env, ctx, "오늘")).json(), { type: 6 }); // 버튼은 보던 글을 고친다
    await work;
  } finally { globalThis.fetch = real; }
  const shown = sent.map((b) => b.components[0].components);
  assert.deepEqual(shown.map((c) => c[0].content.split("\n")[0]), ["### 이번 달 공부시간", "### 오늘 공부시간"]);
  assert.match(shown[0][0].content, /지금 2위예요. 1위까지 20분 남았어요/);
  assert.deepEqual([shown[0][2].content, shown[0][4].content], ["🥇 **나** 50분", "🥈 **가** 30분 ← 나"]);
  assert.deepEqual(sent[0].attachments.map((a) => a.filename), ["bar0.png", "bar1.png"]);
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
test("40명이 넘어도 공부하던 사람은 매분 확인하고, 오래 쉰 사람이 돌아오면 알아챈다", async () => {
  const { db, env } = open();
  const now = Date.parse("2026-12-30T03:01:00Z"), tick = now / 60_000;
  const add = db.prepare("INSERT INTO members VALUES (?, ?, ?)");
  add.run("1", "처음부터", "2026-01-01"); // 제일 먼저 참여했지만 방금까지 공부했다
  add.run("2", "돌아옴", "2026-01-01"); // 오래전에 공부하고 쉬었다
  for (let i = 0; i < 60; i++) add.run(`${100 + i}`, "가", "2026-12-20");
  db.exec(`INSERT INTO study VALUES ('1', '2026-12-30', 5, ${tick - 1}), ('1', '2026-06-01', 5, 1), ('2', '2026-06-01', 5, 1)`);
  const real = globalThis.fetch;
  let asked = [];
  globalThis.fetch = async (url) => {
    const id = url.split("/").pop();
    asked.push(id);
    return ["1", "2"].includes(id) ? Response.json({ channel_id: "S", self_stream: true }) : Response.json({}, { status: 404 });
  };
  const minutes = (id) => db.prepare("SELECT minutes FROM study WHERE user_id = ? AND day = '2026-12-30'").get(id)?.minutes ?? 0;
  try {
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      asked = [];
      await onTick(env, now + i * 60_000);
      const people = asked.filter((id) => !id.includes(".png"));
      assert.equal(people.length, 40);
      assert.equal(new Set(people).size, 40);
      people.forEach((id) => seen.add(id));
    }
    assert.equal(minutes("1"), 17);
    assert.ok(minutes("2") >= 6, `돌아온 사람 ${minutes("2")}분`); // 나머지 27명을 5명씩 보므로 늦어도 6분째에 알아챈다
    assert.equal(seen.size, 62);
  } finally { globalThis.fetch = real; }
});
test("주간 결과는 월요일에 한 번만 올라오고, 실패하면 다음 분에 다시 한다", async () => {
  const { db, env } = open();
  db.exec("INSERT INTO members VALUES ('1', '가', '2026-12-01'), ('2', '나', '2026-12-01'); INSERT INTO study VALUES ('1', '2026-12-28', 90, 1), ('2', '2027-01-03', 60, 1)");
  const real = globalThis.fetch;
  const sent = [];
  let ok = false;
  globalThis.fetch = async (url, { body }) => { sent.push(body); return ok ? Response.json({ id: "1" }) : Response.json({}, { status: 500 }); };
  const at = (time) => Date.parse(`2027-01-04T${time}:00+09:00`);
  try {
    await postWeekly(env, at("00:00"));
    assert.equal(sent.length, 0); // 새 현황판을 그리는 때는 피한다
    await assert.rejects(postWeekly(env, at("00:02")));
    ok = true;
    await postWeekly(env, at("00:03"));
    await postWeekly(env, at("00:04"));
  } finally { globalThis.fetch = real; }
  assert.equal(sent.length, 2);
  const body = JSON.parse(sent[1].get("payload_json"));
  assert.deepEqual(body.attachments.slice(-2).map((a) => a.filename), ["bar0.png", "bar1.png"]);
  assert.match(JSON.stringify(body), /1위 가.*2위 나/);
});
test("참여 버튼을 누르면 스터디원 역할을 주고, 있으면 또 주지 않고, 못 줘도 기록은 보여준다", async (t) => {
  t.mock.method(console, "error", () => {});
  const { env } = open();
  const real = globalThis.fetch;
  let calls = [], status = 204;
  globalThis.fetch = async (url, { method, body }) => {
    const path = url.split("/v10")[1];
    if (method === "PUT") { calls.push(path); return status === 204 ? new Response(null, { status }) : Response.json({}, { status }); }
    if (method === "PATCH") calls.push(JSON.parse(body.get?.("payload_json") ?? body).components[0].components.find((c) => c.content).content.split("\n").slice(0, 2).join("|"));
    return Response.json(path.endsWith("/roles") ? [{ id: "R", name: "스터디원" }] : {});
  };
  const press = async (roles) => {
    calls = [];
    let work;
    await onButton.join({ token: "t", member: { roles, user: { id: "1", username: "가" } } }, env, { waitUntil: (p) => { work = p; } });
    await work;
    return calls;
  };
  try {
    const first = await press([]);
    assert.equal(first[0], "/guilds/G/members/1/roles/R");
    assert.match(first[1], /참여 완료/);
    assert.equal((await press(["R"])).length, 1);
    status = 403;
    assert.match((await press([]))[1], /내 기록.*스터디원.*못 줬어요/);
  } finally { globalThis.fetch = real; }
});
test("현황판을 고칠 때 그대로인 사진은 두고 바뀐 사진만 올린다", async () => {
  const { db, env } = open();
  const { day } = kst();
  const face = Buffer.alloc(600).toString("base64");
  db.exec(`INSERT INTO members VALUES ('1', '가', '${day}'), ('2', '나', '${day}'); INSERT INTO goals VALUES ('1', 100), ('2', 100);
    INSERT INTO study VALUES ('1', '${day}', 10, 1), ('2', '${day}', 20, 1);
    INSERT INTO faces VALUES ('1', '', '${face}'), ('2', '', '${face}'); INSERT INTO boards VALUES ('${day}', 'm')`);
  const real = globalThis.fetch;
  let message = {}, sent;
  globalThis.fetch = async (url, { method, body }) => {
    if (method === "GET") return Response.json(message);
    sent = JSON.parse(body.get?.("payload_json") ?? body);
    message = JSON.parse(JSON.stringify(sent)); // 디스코드처럼 사진마다 번호를 붙여 돌려준다.
    for (const { accessory } of message.components[0].components)
      if (accessory) accessory.media = { attachment_id: `id-${accessory.media.url.slice(13)}`, url: accessory.media.url.replace("attachment://", "https://cdn/a/b/") };
    return Response.json(message);
  };
  const edit = async () => { await refreshBoard(env); return sent.attachments.map((a) => `${typeof a.id === "number" ? "새로" : "그대로"} ${a.filename[0]}`).sort(); };
  try {
    assert.deepEqual(await edit(), ["새로 1", "새로 2"]);
    assert.deepEqual(await edit(), ["그대로 1", "그대로 2"]);
    db.exec("UPDATE study SET minutes = 50 WHERE user_id = '1'");
    assert.deepEqual(await edit(), ["그대로 2", "새로 1"]);
  } finally { globalThis.fetch = real; }
});
test("디데이는 넣은 사람 것이고, 주인 없는 예전 것은 다시 넣으면 내 것이 된다", async () => {
  const { db, env } = open();
  db.exec("INSERT INTO ddays VALUES ('예전', '2099-01-01')");
  const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
  const all = () => db.prepare("SELECT user_id || ':' || name || ':' || day AS d FROM user_ddays ORDER BY d").all().map((r) => r.d);
  db.exec(schema); // 예전 표에서 옮긴다
  assert.deepEqual(all(), [":예전:2099-01-01"]);
  const ctx = { waitUntil: () => {} };
  const member = (id) => ({ user: { id } });
  const add = async (id, name, day) => (await (await onModal.dday({ member: member(id), data: { components: [["name", name], ["day", day]].map(([custom_id, value]) => ({ components: [{ custom_id, value }] })) } }, env, ctx)).json()).data.content;
  const remove = (id, name) => commands.디데이({ member: member(id), data: { options: [{ type: 1, name: "삭제", options: [{ name: "이름", value: name }] }] } }, env, ctx);
  await add("1", "예전", "2099-02-02");
  await add("1", "기사", "2099-3-4");
  await add("2", "기사", "2099-05-05");
  assert.match(await add("1", "기사", "내일"), /처럼 써 주세요/);
  assert.match(await add("1", "기사", "2020-01-01"), /지난 날짜/);
  assert.deepEqual(all(), ["1:기사:2099-03-04", "1:예전:2099-02-02", "2:기사:2099-05-05"]);
  await remove("2", "예전"); // 남의 것은 못 지운다
  await remove("2", "기사");
  db.exec(schema); // 다시 돌려도 그대로다
  assert.deepEqual(all(), ["1:기사:2099-03-04", "1:예전:2099-02-02"]);
});
test("디데이 표가 없어도 현황판은 그려진다", async (t) => {
  t.mock.method(console, "error", () => {});
  const { db, env } = open();
  db.exec("DROP TABLE user_ddays");
  db.prepare("INSERT INTO boards VALUES (?, 'm')").run(kst().day);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, { method }) => { sent.push(method); return Response.json({}); });
  await refreshBoard(env);
  assert.ok(sent.includes("PATCH"));
});
