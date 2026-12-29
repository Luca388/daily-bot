// 프로필 사진에 목표 테두리를 두른 PNG. 네트워크나 DB를 쓰지 않는다.
// 사진은 한 번만 색 번호 그림으로 만들어 두고(make), 그 뒤로는 색표만 바꾼다(paint).
// 테두리 한 조각(1%)이 색 번호 하나라서, 그림을 다시 압축하지 않아도 테두리가 차오른다.
import { chunk, decode, end, join, pipe, start } from "./png.js";

const PHOTO = 96; // 사진 지름. 디스코드가 그림을 80px쯤으로 보여줘서 이 정도면 폰에서도 선명하다.
const SIZE = 126;
const RING = [54, 62]; // 테두리 안쪽과 바깥쪽 반지름
const STEPS = 100;
const CLEAR = STEPS; // 0~99 테두리, 100 투명, 101부터 사진 색
const COLORS = 155;
const GREEN = [94, 224, 138], GRAY = [163, 168, 179], EMPTY = [63, 66, 74];

/** 사진에 많이 쓰인 색 COLORS개를 고른다. 색을 비슷한 것끼리 반씩 나누어 간다. */
function pickColors({ width, height, rgb }) {
  const bin = new Uint16Array(width * height); // 픽셀마다 색 묶음(빨강, 초록, 파랑 5비트씩)
  const count = new Uint32Array(1 << 15);
  const used = [];
  for (let i = 0, j = 0; i < bin.length; i++, j += 3) {
    const k = ((rgb[j] >> 3) << 10) | ((rgb[j + 1] >> 3) << 5) | (rgb[j + 2] >> 3);
    bin[i] = k;
    if (!count[k]++) used.push(k);
  }
  const box = (list) => {
    let n = 0, r0 = 31, r1 = 0, g0 = 31, g1 = 0, b0 = 31, b1 = 0;
    for (const k of list) {
      const r = k >> 10, g = (k >> 5) & 31, b = k & 31;
      n += count[k];
      if (r < r0) r0 = r; if (r > r1) r1 = r;
      if (g < g0) g0 = g; if (g > g1) g1 = g;
      if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    const range = Math.max(r1 - r0, g1 - g0, b1 - b0);
    return { list, n, shift: range === r1 - r0 ? 10 : range === g1 - g0 ? 5 : 0, score: range * Math.sqrt(n) };
  };
  const boxes = [box(used)];
  while (boxes.length < COLORS) {
    let i = 0;
    for (let j = 1; j < boxes.length; j++) if (boxes[j].score > boxes[i].score) i = j;
    const { list, n, shift, score } = boxes[i];
    if (score <= 0) break;
    list.sort((a, b) => ((a >> shift) & 31) - ((b >> shift) & 31));
    let cut = 1;
    for (let seen = count[list[0]]; cut < list.length - 1 && seen < n / 2; cut++) seen += count[list[cut]];
    boxes[i] = box(list.slice(0, cut));
    boxes.push(box(list.slice(cut)));
  }
  const number = new Uint8Array(1 << 15);
  boxes.forEach(({ list }, i) => { for (const k of list) number[k] = i; });

  const sum = new Uint32Array(COLORS * 3);
  const index = new Uint8Array(bin.length);
  for (let i = 0, j = 0; i < bin.length; i++, j += 3) {
    const c = (index[i] = number[bin[i]]) * 3;
    sum[c] += rgb[j];
    sum[c + 1] += rgb[j + 1];
    sum[c + 2] += rgb[j + 2];
  }
  const table = new Uint8Array(COLORS * 3);
  boxes.forEach(({ n }, i) => { for (let c = i * 3; c < i * 3 + 3; c++) table[c] = sum[c] / n; });
  return { table, index };
}

/** 가운데에서 세로로 dy 떨어진 줄에서, 반지름 r인 원의 가로 절반 길이. */
const half = (r, dy) => (Math.abs(dy) < r ? Math.round(Math.sqrt(r * r - dy * dy)) : 0);

/** PNG 사진으로 저장해 둘 그림을 만든다. 사진이 바뀔 때만 부른다. */
export async function make(png) {
  const image = await decode(png);
  const { table, index } = pickColors(image);
  const raw = new Uint8Array(SIZE * (SIZE + 1)).fill(CLEAR);
  const mid = SIZE / 2, edge = mid - PHOTO / 2;
  for (let y = 0; y < SIZE; y++) {
    const dy = y + 0.5 - mid, row = y * (SIZE + 1);
    raw[row] = 0; // 줄마다 필터 종류. 쓰지 않는다.
    const out = half(RING[1], dy), hole = half(RING[0], dy), inner = half(PHOTO / 2, dy);
    for (let d = hole; d < out; d++) { // 테두리는 좌우가 대칭이다.
      const n = Math.floor((Math.atan2(d + 0.5, -dy) / (2 * Math.PI)) * STEPS);
      raw[row + 1 + mid + d] = n;
      raw[row + mid - d] = STEPS - 1 - n;
    }
    const from = Math.floor(((y - edge) * image.height) / PHOTO) * image.width;
    for (let x = mid - inner; x < mid + inner; x++)
      raw[row + 1 + x] = CLEAR + 1 + index[from + Math.floor(((x - edge) * image.width) / PHOTO)];
  }
  const saved = join([table, chunk("IDAT", await pipe(raw, new CompressionStream("deflate")))]);
  return btoa(String.fromCharCode(...saved));
}

const unpack = (text) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const raw = atob(text), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

const header = start(SIZE, SIZE);
const clear = chunk("tRNS", new Uint8Array(CLEAR + 1).fill(255).fill(0, CLEAR));

/** make로 만든 그림에 percent만큼 찬 테두리를 두른다. lit이 거짓이면 흑백으로 흐리게 한다. */
export function paint(saved, percent, lit = true) {
  const bytes = unpack(saved);
  const table = new Uint8Array((CLEAR + 1 + COLORS) * 3);
  for (let i = 0; i < STEPS; i++) table.set(i < percent ? (lit ? GREEN : GRAY) : EMPTY, i * 3);
  const photo = table.subarray((CLEAR + 1) * 3);
  photo.set(bytes.subarray(0, COLORS * 3));
  if (!lit) for (let i = 0; i < photo.length; i += 3)
    photo.fill((photo[i] * 0.3 + photo[i + 1] * 0.59 + photo[i + 2] * 0.11) * 0.5 + 22, i, i + 3);
  return join([header, chunk("PLTE", table), clear, bytes.subarray(COLORS * 3), end]);
}
