import test from "node:test";
import assert from "node:assert/strict";
import { nextName, parseForm } from "../src/features/rooms.js";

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
