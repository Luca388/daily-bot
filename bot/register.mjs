// 잔디 이모지를 봇에 올리고 명령어를 서버에 등록한다. 명령어를 바꿨을 때 다시 실행한다.
import { readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { commands } from "./src/features/index.js";

const toml = readFileSync("wrangler.toml", "utf8");
const v = (k) => toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]+)"`, "m"))?.[1];
const token = readFileSync(".dev.vars", "utf8").match(/^DISCORD_BOT_TOKEN\s*=\s*"?([^"\s]+)/m)?.[1];
const app = `/applications/${v("DISCORD_APP_ID")}`;

async function call(method, path, body) {
  const res = await fetch((process.env.DISCORD_API || "https://discord.com/api/v10") + path, {
    method,
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    console.error(`실패 ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  return res.json();
}

// 깃허브 잔디 색 (어두운 화면 기준). 마지막은 자리만 차지하는 투명한 칸.
const COLORS = {
  grass_0: [128, 128, 128, 60],
  grass_1: [14, 68, 41, 255],
  grass_2: [0, 109, 50, 255],
  grass_3: [38, 166, 65, 255],
  grass_4: [57, 211, 83, 255],
  grass_blank: [0, 0, 0, 0],
};

export function png([r, g, b, a], size = 128, margin = 6, radius = 22) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const edge = (p) => Math.max(margin + radius - p - 0.5, p + 0.5 - (size - margin - radius), 0);
      const cover = Math.min(Math.max(radius - Math.hypot(edge(x), edge(y)) + 0.5, 0), 1);
      row.set([r, g, b, Math.round(a * cover)], 1 + x * 4);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0)),
  ]);
}

if (process.argv[1]?.endsWith("register.mjs")) {
  const { items } = await call("GET", `${app}/emojis`);
  const cells = [];
  for (const [name, color] of Object.entries(COLORS)) {
    const emoji = items.find((e) => e.name === name)
      ?? (await call("POST", `${app}/emojis`, { name, image: `data:image/png;base64,${png(color).toString("base64")}` }));
    cells.push(`<:${name}:${emoji.id}>`);
  }
  writeFileSync("src/emojis.js", `// npm run register가 만든 파일. 직접 고치지 않는다.\nexport default ${JSON.stringify(cells, null, 2)};\n`);
  await call("PUT", `${app}/guilds/${v("GUILD_ID")}/commands`, commands);
  console.log(`잔디 이모지 ${cells.length}개와 명령어 ${commands.length}개를 준비했어요. 이제 npm run deploy를 실행하세요.`);
}
