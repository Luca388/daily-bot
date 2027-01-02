import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { nextName, onButton, onModal, parseForm } from "../src/features/rooms.js";
import { forgetRole } from "../src/features/board.js";

beforeEach(forgetRole);

const form = (name, limit) => [["name", name], ["limit", limit]].map(([custom_id, value]) => ({ components: [{ custom_id, value }] }));

test("방 이름과 인원을 읽는다", () => {
  assert.deepEqual(parseForm(form(" 알고리즘 ", "4")), { name: "알고리즘", user_limit: 4 });
  assert.deepEqual(parseForm(form("", "")), { name: "", user_limit: 0 });
  assert.equal(parseForm(form("a", "네")), null);
  assert.equal(parseForm(form("a", "-1")), null);
});
test("이름을 비우면 빈 번호부터 쓴다", () => {
  assert.equal(nextName([]), "공부방 1");
  assert.equal(nextName(["공부방 1", "공부방 3", "알고리즘"]), "공부방 2");
});
test("새 방은 스터디원과 봇에게만 보이고, 그 역할이 없는 서버면 그대로 둔다", async (t) => {
  const run = async (roles) => {
    forgetRole();
    const made = [];
    let answer, work;
    t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
      if (method === "POST" && url.endsWith("/guilds/G/channels")) made.push(JSON.parse(body));
      if (method === "PATCH") answer = JSON.parse(body).content;
      return Response.json(url.endsWith("/roles") ? roles : { id: "9" });
    });
    const query = { bind: () => query, all: async () => ({ results: [] }), first: async () => null, run: async () => ({ meta: { changes: 1 } }) };
    const it = { token: "t", data: { components: form("", "") }, member: { user: { id: "1" } } };
    onModal["room-new"](it, { DB: { prepare: () => query }, GUILD_ID: "G", DISCORD_APP_ID: "B" }, { waitUntil: (p) => { work = p; } });
    await work;
    assert.match(answer, /방을 만들었어요/);
    return made.map((c) => c.permission_overwrites?.map((o) => [o.id, o.deny ? "숨김" : "보임"]));
  };
  const hidden = [["G", "숨김"], ["R", "보임"], ["B", "보임"]];
  assert.deepEqual(await run([{ id: "R", name: "스터디원" }]), [hidden, hidden, hidden]);
  assert.deepEqual(await run([]), [undefined, undefined, undefined]);
});
test("스터디원이 아니면 방을 만들기 전에 참여하라고 한다", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json([{ id: "R", name: "스터디원" }]));
  const env = { DB: { prepare: () => ({ all: async () => ({ results: [] }) }) }, GUILD_ID: "G" };
  const press = async (roles) => (await onButton["room-new"]({ member: { roles, user: { id: "1" } } }, env)).json();
  assert.match((await press([])).data.content, /먼저 `참여/);
  assert.equal((await press(["R"])).type, 9); // 이름과 인원을 적는 창
});
