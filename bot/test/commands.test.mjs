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
test("이용방법은 채널에 올린 글을 부른 사람에게만 보여준다", async (t) => {
  const bot = (title, description) => ({ author: { id: "BOT" }, embeds: [{ title, description }] });
  const guide = async (channels, messages) => {
    t.mock.method(globalThis, "fetch", async (url) => Response.json(url.includes("/guilds/") ? channels : messages));
    return (await (await onCommand.이용방법({}, { CHANNEL_ID: "1", GUILD_ID: "G", DISCORD_APP_ID: "BOT" })).json()).data;
  };
  const room = [{ id: "9", type: 0, name: "이용방법" }];
  const found = await guide(room, [{ author: { id: "u" }, embeds: [] }, bot("공지", "x"), bot("데일리 로그 이용방법", "내가 고친 글")]);
  assert.equal(found.flags, 64);
  assert.equal(found.embeds[0].description, "내가 고친 글");
  assert.match((await guide(room, [])).embeds[0].description, /<#1>/); // 글이 없으면 양식
  assert.match((await guide([], [])).embeds[0].description, /<#1>/);
});
