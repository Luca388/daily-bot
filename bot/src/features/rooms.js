// 현황판의 '방 만들기'로 공부방을 만든다. 공부방은 카테고리 하나에 집중과 휴식이 들어 있고, 5분 동안 비어 있으면 없앤다.
import { api, COLOR, escapeMd, say } from "../discord.js";
import { studyRole } from "./board.js";

const EMPTY_MINUTES = 5;
const MAX_ROOMS = 5;
const MANAGE_CHANNELS = 1n << 4n;

const input = (custom_id, label, extra) => ({ type: 1, components: [{ type: 4, custom_id, label, style: 1, required: false, ...extra }] });
const form = (custom_id, title, { name = "", limit = "" } = {}) =>
  Response.json({
    type: 9,
    data: {
      custom_id, title,
      components: [
        input("name", "방 이름", { max_length: 50, value: name, placeholder: "예: 알고리즘 (비우면 공부방 1, 2, 3…)" }),
        input("limit", "최대 인원", { max_length: 2, value: String(limit), placeholder: "비우면 제한 없음. 혼자 하려면 1" }),
      ],
    },
  });

/** 입력창에 쓴 값. 인원이 숫자가 아니면 null. */
export function parseForm(components) {
  const v = Object.fromEntries(components.map((row) => [row.components[0].custom_id, row.components[0].value?.trim() ?? ""]));
  return /^\d{0,2}$/.test(v.limit) ? { name: v.name, user_limit: Number(v.limit) } : null;
}

/** 쓰지 않는 가장 작은 번호로 이름을 짓는다. */
export function nextName(used) {
  let n = 1;
  while (used.includes(`공부방 ${n}`)) n++;
  return `공부방 ${n}`;
}

const panel = (ownerId, restId) => ({
  embeds: [{
    title: "공부방 안내",
    description: `여기서 **화면공유나 캠을 켜면** 공부시간을 재고, <#${restId}>에서는 멈춰요.\n모두 나가고 ${EMPTY_MINUTES}분이 지나면 방이 없어져요.\n\n방장 <@${ownerId}>`,
    color: COLOR,
  }],
  components: [{ type: 1, components: [
    { type: 2, style: 2, label: "이름·인원 바꾸기", custom_id: "room-edit" },
    { type: 2, style: 4, label: "방 닫기", custom_id: "room-close" },
  ] }],
});

/** 버튼을 누른 사람이 방장이나 채널 관리자면 그 방을, 아니면 null. */
async function managed(it, env) {
  const room = await env.DB.prepare("SELECT * FROM study_rooms WHERE focus_id = ?1").bind(it.channel_id).first();
  const allowed = room && (room.owner_id === it.member.user.id || (BigInt(it.member.permissions) & MANAGE_CHANNELS) !== 0n);
  return allowed ? room : null;
}

/** 디스코드가 막은 까닭. 모르는 오류면 다시 던진다. */
function reason(e) {
  if (e.status === 403) return "봇 역할에 채널 관리 권한이 필요해요. 관리자에게 말해 주세요.";
  if (e.status === 429) return "디스코드가 방 이름을 10분에 두 번까지만 바꾸게 해요. 조금 뒤에 다시 해 주세요.";
  throw e;
}

export const onButton = {
  async "room-new"(it, env) {
    const [rooms, role] = await Promise.all([listRooms(env), studyRole(env)]);
    if (role && !it.member.roles.includes(role.id)) return say("먼저 `참여 · 내 기록`을 눌러 주세요. 그러면 공부방이 보여요."); // 만들어도 자기 방이 안 보인다.
    const mine = rooms.find((r) => r.owner_id === it.member.user.id);
    if (mine) return say(`이미 만든 방이 있어요: <#${mine.focus_id}>`);
    if (rooms.length >= MAX_ROOMS) return say("방이 너무 많아요. 있는 방에 들어가 주세요.");
    return form("room-new", "공부방 만들기");
  },
  async "room-edit"(it, env) {
    const room = await managed(it, env);
    if (!room) return say("방장만 바꿀 수 있어요.");
    const { user_limit } = await api(env, "GET", `/channels/${room.focus_id}`);
    return form("room-edit", "이름·인원 바꾸기", { name: room.name, limit: user_limit || "" });
  },
  async "room-close"(it, env, ctx) {
    const room = await managed(it, env);
    if (!room) return say("방장만 닫을 수 있어요.");
    ctx.waitUntil(close(env, room));
    return say("방을 닫을게요.");
  },
};

export const onModal = {
  "room-new"(it, env, ctx) {
    const want = parseForm(it.data.components);
    if (!want) return say("최대 인원은 숫자로 써 주세요.");
    // 3초 안에 답해야 하므로 먼저 "생각 중"을 띄우고, 방을 만든 뒤 답을 채운다.
    ctx.waitUntil((async () => {
      const content = await create(env, it.member.user.id, want).catch((e) => {
        try { return reason(e); } catch { console.error(e); return "문제가 생겼어요. 잠시 뒤에 다시 해 주세요."; }
      });
      await api(env, "PATCH", `/webhooks/${env.DISCORD_APP_ID}/${it.token}/messages/@original`, { content });
    })());
    return Response.json({ type: 5, data: { flags: 64 } });
  },
  async "room-edit"(it, env) {
    const room = await managed(it, env);
    if (!room) return say("방장만 바꿀 수 있어요.");
    const want = parseForm(it.data.components);
    if (!want) return say("최대 인원은 숫자로 써 주세요.");
    try {
      const { user_limit } = want;
      await Promise.all([room.focus_id, room.rest_id].map((id) => api(env, "PATCH", `/channels/${id}`, { user_limit })));
      // 이름은 바뀌었을 때만 보낸다. 디스코드가 이름 변경 횟수를 제한한다.
      if (want.name && want.name !== room.name) {
        await api(env, "PATCH", `/channels/${room.category_id}`, { name: want.name });
        await env.DB.prepare("UPDATE study_rooms SET name = ?2 WHERE focus_id = ?1").bind(room.focus_id, want.name).run();
      }
      return say("바꿨어요.");
    } catch (e) {
      return say(reason(e));
    }
  },
};

const VIEW = "1024"; // 채널 보기 권한

/** 스터디원과 봇에게만 보이게 하는 권한. 스터디원 역할이 없는 서버면 모두에게 보이게 둔다. */
async function onlyStudents(env) {
  const role = await studyRole(env);
  return role && [
    { id: env.GUILD_ID, type: 0, deny: VIEW }, // 서버 ID와 같은 역할이 @everyone이다.
    { id: role.id, type: 0, allow: VIEW },
    { id: env.DISCORD_APP_ID, type: 1, allow: VIEW },
  ];
}

/** 카테고리와 집중, 휴식을 만들고 알려줄 말을 돌려준다. 끝까지 못 만들면 만든 것을 지운다. */
async function create(env, ownerId, want) {
  const [rooms, permission_overwrites] = await Promise.all([listRooms(env), onlyStudents(env)]);
  const name = want.name || nextName(rooms.map((r) => r.name));
  const made = [];
  const add = async (body) => {
    const { id } = await api(env, "POST", `/guilds/${env.GUILD_ID}/channels`, { ...body, permission_overwrites });
    made.unshift(id); // 지울 때는 안에 있는 방부터 지운다.
    return id;
  };
  let saved = false;
  let focus, rest;
  try {
    const parent_id = await add({ type: 4, name });
    focus = await add({ type: 2, name: "집중", parent_id, user_limit: want.user_limit });
    rest = await add({ type: 2, name: "휴식", parent_id, user_limit: want.user_limit });
    const { meta } = await env.DB.prepare(
      "INSERT OR IGNORE INTO study_rooms (focus_id, rest_id, category_id, name, owner_id, seen_tick) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    ).bind(focus, rest, parent_id, name, ownerId, Math.floor(Date.now() / 60_000)).run();
    saved = meta.changes > 0;
  } finally {
    if (!saved) for (const id of made) await api(env, "DELETE", `/channels/${id}`).catch(console.error);
  }
  if (!saved) return "이미 만든 방이 있어요."; // 두 번 눌렀을 때
  await api(env, "POST", `/channels/${focus}/messages`, panel(ownerId, rest)).catch(console.error);
  return `**${escapeMd(name)}** 방을 만들었어요. <#${focus}>을 눌러 들어가세요.\n${EMPTY_MINUTES}분 안에 아무도 안 들어오면 없어져요.`;
}

export const listRooms = async (env) => (await env.DB.prepare("SELECT * FROM study_rooms").all()).results;

/** 사람이 있는 방은 살려 두고, 오래 빈 방은 없앤다. 요청 수를 아끼려고 한 번에 하나만 지운다. */
export async function sweepRooms(env, tick, occupied) {
  if (occupied.length)
    await env.DB.batch(occupied.map((r) => env.DB.prepare("UPDATE study_rooms SET seen_tick = ?2 WHERE focus_id = ?1").bind(r.focus_id, tick)));
  const empty = await env.DB.prepare("SELECT * FROM study_rooms WHERE seen_tick <= ?1 ORDER BY seen_tick LIMIT 1").bind(tick - EMPTY_MINUTES).first();
  if (empty) await close(env, empty);
}

/** 안에 있는 방부터 지운다. 도중에 실패하면 기록이 남아 다음 분에 다시 지운다. */
async function close(env, { focus_id, rest_id, category_id }) {
  for (const id of [focus_id, rest_id, category_id]) {
    try {
      await api(env, "DELETE", `/channels/${id}`);
    } catch (e) {
      if (e.status !== 404) throw e; // 404는 누가 이미 지웠다는 뜻이다.
    }
  }
  await env.DB.prepare("DELETE FROM study_rooms WHERE focus_id = ?1").bind(focus_id).run();
}
