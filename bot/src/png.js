// PNG를 읽고 쓰는 데 쓰는 조각들.
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

export function chunk(type, data) {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

export function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** 8비트 PNG를 { width, height, rgb }로 푼다. 투명한 곳은 back 색과 섞는다. */
export async function decode(png, back = [43, 45, 49]) {
  const view = new DataView(png.buffer, png.byteOffset, png.length);
  if (!SIGNATURE.every((b, i) => png[i] === b)) throw new Error("PNG가 아니다");
  let head, palette, alpha;
  const body = [];
  for (let at = 8; at < png.length;) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + size);
    if (type === "IHDR") head = data;
    else if (type === "PLTE") palette = data;
    else if (type === "tRNS") alpha = data;
    else if (type === "IDAT") body.push(data);
    at += size + 12;
  }
  const [depth, kind, , , interlaced] = head.subarray(8);
  const step = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind];
  if (depth !== 8 || interlaced || !step) throw new Error(`못 읽는 PNG: ${depth}비트, 종류 ${kind}`);
  const width = view.getUint32(16), height = view.getUint32(20), line = width * step;
  const raw = await pipe(join(body), new DecompressionStream("deflate"));

  const px = new Uint8Array(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)], from = y * (line + 1) + 1, to = y * line, up = to - line;
    if (filter === 0 || (filter === 2 && !y)) px.set(raw.subarray(from, from + line), to);
    else if (filter === 2) for (let x = 0; x < line; x++) px[to + x] = raw[from + x] + px[up + x];
    else for (let x = 0; x < line; x++) {
      const a = x >= step ? px[to + x - step] : 0;
      let guess = a;
      if (filter !== 1) {
        const b = y ? px[up + x] : 0;
        if (filter === 3) guess = (a + b) >> 1;
        else {
          const c = x >= step && y ? px[up + x - step] : 0;
          let pa = b - c, pb = a - c, pc = pa + pb;
          if (pa < 0) pa = -pa;
          if (pb < 0) pb = -pb;
          if (pc < 0) pc = -pc;
          guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
      }
      px[to + x] = raw[from + x] + guess;
    }
  }
  if (kind === 2) return { width, height, rgb: px };

  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const s = i * step;
    let r = px[s], g = px[s], b = px[s], a = 255;
    if (kind === 3) { a = alpha?.[r] ?? 255; [r, g, b] = palette.subarray(r * 3, r * 3 + 3); }
    if (kind === 6) { g = px[s + 1]; b = px[s + 2]; a = px[s + 3]; }
    if (kind === 4) a = px[s + 1];
    rgb[i * 3] = back[0] + ((r - back[0]) * a) / 255;
    rgb[i * 3 + 1] = back[1] + ((g - back[1]) * a) / 255;
    rgb[i * 3 + 2] = back[2] + ((b - back[2]) * a) / 255;
  }
  return { width, height, rgb };
}

/** 색 번호(256색)로 그리는 PNG의 앞부분. 뒤에 PLTE, IDAT, end를 잇는다. */
export function start(width, height) {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  data.set([8, 3], 8);
  return join([SIGNATURE, chunk("IHDR", data)]);
}
export const end = chunk("IEND", new Uint8Array());
