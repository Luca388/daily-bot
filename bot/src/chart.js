// 내 기록의 이번 주 막대그래프와 주간 결과와 순위의 막대 PNG. 네트워크나 DB를 쓰지 않는다.
import glyphs, { GLYPH_HEIGHT } from "./glyphs.js";
import { addDays, DAY_NAMES } from "./logic.js";
import { chunk, end, join, pipe, start } from "./png.js";

// 폰에서 절반보다 작게 보이므로 글씨를 크게 둔다.
const WIDTH = 800, HEIGHT = 400;
const LEFT = 90, COLUMN = 98; // 왼쪽은 '목표' 글자 자리
const TOP = 76, BOTTOM = 296; // 막대가 놓이는 높이
const NOW_WIDTH = 40, LAST_WIDTH = 22, GAP = 4, ROUND = 6;

const BACK = [30, 32, 37], WHITE = [242, 243, 245], MUTED = [154, 160, 171];
const NOW = 32, LAST = 33, GOAL = 34, BASE = 35; // 0~15 흰 글씨, 16~31 흐린 글씨의 진하기
const PALETTE = new Uint8Array([
  ...[WHITE, MUTED].flatMap((ink) => Array.from({ length: 16 }, (_, i) => BACK.map((b, c) => b + ((ink[c] - b) * i) / 15))),
  [54, 179, 100], [107, 112, 128], [242, 243, 245], [63, 66, 74],
].flat());

const clock = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/** 모서리를 둥글게 깎을 때 끝에서 r번째 줄에서 잘라 낼 길이. */
const corner = (r) => (r < ROUND ? Math.round(ROUND - Math.sqrt(ROUND ** 2 - (ROUND - r - 0.5) ** 2)) : 0);

/** 색 번호로 그리는 높이 height짜리 빈 그림. */
function canvas(height) {
  const line = WIDTH + 1; // 줄마다 맨 앞에 필터 종류(0)가 한 칸 있다.
  const px = new Uint8Array(line * height);
  return {
    fill(x, y, w, h, color) {
      for (let r = y; r < y + h; r++) px.fill(color, r * line + 1 + x, r * line + 1 + x + w);
    },
    width: (words) => words.reduce((n, w) => n + glyphs[w][0], 0),
    write(words, x, y, muted) {
      for (const word of words) {
        const [w, data] = glyphs[word];
        const raw = atob(data);
        for (let i = 0; i < w * GLYPH_HEIGHT; i++) {
          const byte = raw.charCodeAt(i >> 1);
          const ink = i & 1 ? byte & 15 : byte >> 4;
          if (ink) px[(y + Math.floor(i / w)) * line + 1 + x + (i % w)] = ink + (muted ? 16 : 0);
        }
        x += w;
      }
    },
    /** clear: 아무것도 안 그린 곳을 투명하게 둘지 */
    png: async (clear) => join([start(WIDTH, height), chunk("PLTE", PALETTE), ...(clear ? [chunk("tRNS", new Uint8Array(1))] : []), chunk("IDAT", await pipe(px, new CompressionStream("deflate"))), end]),
  };
}

/** monday부터 한 주의 공부시간을, 지난주와 목표가 있으면 같이 그린다. 두 주 모두 기록이 없으면 null. */
export async function weekChart({ minutes, goal }, monday, today) {
  const days = DAY_NAMES.map((name, i) => {
    const day = addDays(monday, i);
    return { name, day, now: minutes.get(day) ?? 0, last: minutes.get(addDays(day, -7)) ?? 0 };
  });
  if (!days.some((d) => d.now || d.last)) return null;

  const { fill, write, width, png } = canvas(HEIGHT);
  const most = Math.max(60, goal ?? 0, ...days.flatMap((d) => [d.now, d.last]));
  const tall = (m) => (m ? Math.max(3, Math.round((m / most) * (BOTTOM - TOP))) : 0);
  const bar = (x, w, m, color) => {
    const h = tall(m);
    for (let r = 0; r < h; r++) { // 위쪽 모서리만 둥글게 깎는다.
      const cut = corner(r);
      fill(x + cut, BOTTOM - h + r, w - cut * 2, 1, color);
    }
  };

  const compare = days.some((d) => d.last);
  fill(LEFT, BOTTOM, COLUMN * 7, 2, BASE);
  days.forEach((d, i) => {
    const mid = LEFT + COLUMN * i + COLUMN / 2;
    const all = compare ? LAST_WIDTH + GAP + NOW_WIDTH : NOW_WIDTH;
    if (compare) bar(mid - all / 2, LAST_WIDTH, d.last, LAST);
    bar(mid + all / 2 - NOW_WIDTH, NOW_WIDTH, d.now, NOW);
    write([d.name], Math.round(mid - width([d.name]) / 2), BOTTOM + 14, d.day !== today);
    if (d.now) {
      const words = [...clock(d.now)];
      write(words, Math.round(mid - width(words) / 2), BOTTOM + 52);
    }
  });
  if (goal) {
    const y = BOTTOM - tall(goal);
    fill(LEFT, y - 1, COLUMN * 7, 3, GOAL);
    write(["목표"], LEFT - 12 - width(["목표"]), y - GLYPH_HEIGHT / 2);
  }
  if (compare) { // 막대가 두 가지일 때만 무엇인지 적는다.
    let x = LEFT;
    for (const [word, color] of [["지난주", LAST], ["이번 주", NOW]]) {
      fill(x, 24, 20, 20, color);
      write([word], x + 30, 16, true);
      x += 30 + width([word]) + 34;
    }
  }
  return png();
}

const ROW = 64, THICK = 36; // 순위 그래프에서 한 사람이 차지하는 높이와 막대 두께
const BAR_LEFT = 110, BAR_MAX = 550;

/** 순위대로 한 사람에 막대 하나. people: [{ rank, sum: 공부한 분 }]. 견줄 사람이 없으면 null. */
export async function rankChart(people) {
  const rows = people.slice(0, 5); // 더 그리면 무료 한도(한 번에 CPU 10ms)를 넘길 수 있다.
  if (rows.length < 2) return null;
  const { fill, write, width, png } = canvas(ROW * rows.length + 28);
  rows.forEach(({ rank, sum }, i) => {
    const y = 14 + ROW * i + (ROW - THICK) / 2;
    const long = Math.max(ROUND, Math.round((sum / rows[0].sum) * BAR_MAX));
    for (let r = 0; r < THICK; r++) fill(BAR_LEFT, y + r, long - corner(Math.min(r, THICK - 1 - r)), 1, NOW); // 오른쪽 끝만 둥글다.
    const name = [...String(rank), "위"];
    write(name, BAR_LEFT - 16 - width(name), y, rank > 1);
    write([...clock(sum)], BAR_LEFT + long + 14, y);
  });
  return png();
}

const THIN = 20; // /순위에서 이름 아래에 까는 막대의 높이

/** 이름 아래에 까는 가로 막대. ratio: 1위를 1로 본 길이, mine: 내 막대면 초록색 */
export async function barStrip(ratio, mine) {
  const { fill, png } = canvas(THIN);
  const pill = (w, color) => { // 양쪽 끝이 둥근 막대
    for (let y = 0; y < THIN; y++) {
      const r = THIN / 2, cut = Math.round(r - Math.sqrt(r * r - (y + 0.5 - r) ** 2));
      fill(cut, y, w - cut * 2, 1, color);
    }
  };
  pill(WIDTH, BASE);
  pill(Math.max(THIN, Math.round(ratio * WIDTH)), mine ? NOW : LAST);
  return png(true);
}
