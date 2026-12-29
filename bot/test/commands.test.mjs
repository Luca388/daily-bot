import test from "node:test";
import assert from "node:assert/strict";
import { commands, onCommand } from "../src/features/index.js";

test("등록하는 명령어마다 처리하는 함수가 있다", () => {
  for (const c of commands) assert.equal(typeof onCommand[c.name], "function", c.name);
  assert.equal(new Set(commands.map((c) => c.name)).size, commands.length);
});
test("디스코드 길이 제한과 이름 규칙을 지킨다", () => {
  const check = (o) => {
    assert.ok(o.type === 3 && !o.description ? o.name.length <= 32 : /^[-_\p{L}\p{N}]{1,32}$/u.test(o.name), o.name);
    if (o.description !== undefined) assert.ok(o.description.length >= 1 && o.description.length <= 100);
    o.options?.forEach(check);
  };
  commands.forEach(check);
});
test("이용방법은 부른 사람에게만 보인다", async () => {
  const { data } = await onCommand.이용방법({}, { CHANNEL_ID: "1" }).json();
  assert.equal(data.flags, 64);
  assert.match(data.embeds[0].description, /<#1>/);
});
