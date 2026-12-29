import test from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateSync } from "node:zlib";
import { make, paint } from "../src/face.js";
import { decode } from "../src/png.js";
import { saveFace } from "../src/features/faces.js";

const chunk = (type, data) => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
};
/** 왼쪽 위에서 오른쪽 아래로 색이 바뀌는 사진. 줄마다 다른 필터를 쓴다. */
function photo(size, step) {
  const at = (x, y, c) => (x < 0 || y < 0 ? 0 : [x * 2, y * 2, 200, 255].map((v) => v & 255)[c]);
  const raw = [];
  for (let y = 0; y < size; y++) {
    const f = y % 5;
    raw.push(f);
    for (let x = 0; x < size; x++) for (let c = 0; c < step; c++) {
      const [a, b, d] = [at(x - 1, y, c), at(x, y - 1, c), at(x - 1, y - 1, c)];
      const p = a + b - d, [pa, pb, pc] = [a, b, d].map((v) => Math.abs(p - v));
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : d;
      raw.push((at(x, y, c) - [0, a, b, (a + b) >> 1, paeth][f]) & 255);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, step === 4 ? 6 : 2], 8);
  return new Uint8Array(Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.from(raw))), chunk("IEND", Buffer.alloc(0))]));
}
const pixel = ({ width, rgb }, x, y) => [...rgb.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)];
const near = (got, want, by) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${got} / ${want}`);

test("필터와 색 종류가 달라도 PNG를 똑바로 읽는다", async () => {
  for (const step of [3, 4]) {
    const img = await decode(photo(64, step));
    for (const [x, y] of [[0, 0], [5, 1], [33, 7], [63, 63]]) assert.deepEqual(pixel(img, x, y), [x * 2, y * 2, 200]);
  }
  await assert.rejects(decode(new Uint8Array(20)), /PNG/);
});
test("테두리는 12시부터 시계 방향으로 찬 만큼만 초록이고 사진은 그대로다", async () => {
  const saved = await make(photo(128, 4));
  const show = async (percent, lit) => decode(paint(saved, percent, lit));
  const GREEN = [94, 224, 138], EMPTY = [63, 66, 74];
  const right = [63 + 57, 63], left = [63 - 58, 63]; // 25%와 75% 자리
  const half = await show(50);
  assert.deepEqual([pixel(half, ...right), pixel(half, ...left)], [GREEN, EMPTY]);
  assert.deepEqual(pixel(await show(0), ...right), EMPTY);
  assert.deepEqual(pixel(await show(100), ...left), GREEN);
  near(pixel(half, 63, 63), [128, 128, 200], 20); // 사진 한가운데 색. 155색으로 줄여서 조금 다르다.
  const [r, g, b] = pixel(await show(50, false), 63, 63);
  assert.ok(r === g && g === b);
});
test("사진은 처음과 바뀌었을 때만 만들고, 못 받으면 다음에 다시 한다", async () => {
  const faces = new Map();
  const env = { DB: { prepare: (sql) => ({ bind: (id, v) => ({
    all: async () => ({ results: JSON.parse(id).filter((u) => faces.has(u)).map((u) => ({ user_id: u, avatar: faces.get(u).avatar, missing: !faces.get(u).data })) }),
    run: async () => faces.set(id, { ...faces.get(id), [sql.startsWith("UPDATE") ? "data" : "avatar"]: v }),
  }) }) } };
  const real = globalThis.fetch;
  const asked = [];
  let ok = false;
  globalThis.fetch = async (url) => { asked.push(url); return new Response(ok ? photo(128, 3) : "x", { status: ok ? 200 : 500 }); };
  try {
    const me = [{ user_id: "410000000000000000", avatar: "aa" }];
    assert.equal(await saveFace(env, me, 1), false);
    ok = true;
    assert.equal(await saveFace(env, me, 1), true);
    assert.equal(await saveFace(env, me, 1), false); // 이미 있다
    delete faces.get(me[0].user_id).data; // 만들다가 멈췄다
    assert.equal(await saveFace(env, me, 1), false);
    assert.equal(await saveFace(env, me, 5), true);
    me[0].avatar = "bb";
    assert.equal(await saveFace(env, me, 1), true);
    me[0].avatar = null;
    assert.equal(await saveFace(env, me, 1), true);
    assert.equal(await saveFace(env, me, 1), false);
    assert.equal(asked.length, 5);
    assert.match(asked[3], /bb\.png/);
    assert.match(asked[4], /embed\/avatars\/\d\.png/);
  } finally { globalThis.fetch = real; }
});
