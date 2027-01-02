// 디스코드와 주고받는 공통 부분.
const API = (env) => env.DISCORD_API || "https://discord.com/api/v10";
const NO_PING = { parse: [] };
export const COLOR = 0x2da44e;

export const reply = (data) => Response.json({ type: 4, data: { allowed_mentions: NO_PING, ...data } });
/** 명령을 쓴 사람에게만 보이는 답. */
export const say = (content) => reply({ content, flags: 64 });

/** 입력창의 한 줄짜리 칸. */
export const input = (custom_id, label, extra) => ({ type: 1, components: [{ type: 4, custom_id, label, style: 1, required: false, ...extra }] });
/** 입력창에 쓴 값. { custom_id: 값 } */
export const inputs = (it) => Object.fromEntries(it.data.components.map((row) => [row.components[0].custom_id, row.components[0].value?.trim() ?? ""]));

/** 그림을 붙이거나 오래 걸리는 답. 먼저 열어 두고 run(answer)에서 채운다. 누른 글을 고치려면 update를 켠다. 아니면 쓴 사람에게만 보이는 새 답이 된다. */
export function later(it, env, ctx, run, update) {
  const answer = (body, files) => api(env, "PATCH", `/webhooks/${env.DISCORD_APP_ID}/${it.token}/messages/@original`, body, files);
  ctx.waitUntil(run(answer).catch((e) => {
    console.error(e);
    const sorry = { content: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." };
    // 누른 글은 그대로 두고 따로 알린다.
    return (update ? api(env, "POST", `/webhooks/${env.DISCORD_APP_ID}/${it.token}`, { ...sorry, flags: 64 }) : answer(sorry)).catch(console.error);
  }));
  return Response.json(update ? { type: 6 } : { type: 5, data: { flags: 64 } });
}

/** files: 같이 올릴 [{ name, bytes }]. 본문에서 attachment://name으로 가리킨다. 글을 고칠 때 이미 올라간 파일을 두려면 body.attachments에 [{ id, filename }]을 적는다. */
export async function api(env, method, path, body, files) {
  let send = body && JSON.stringify({ allowed_mentions: NO_PING, ...body, ...(files && { attachments: [...(body.attachments ?? []), ...files.map((f, id) => ({ id, filename: f.name }))] }) });
  if (files) {
    const form = new FormData();
    form.append("payload_json", send);
    files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.bytes], { type: "image/png" }), f.name));
    send = form;
  }
  const res = await fetch(API(env) + path, {
    method,
    headers: {
      authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      ...(body && !files ? { "content-type": "application/json" } : {}),
    },
    body: send,
  });
  if (!res.ok) throw Object.assign(new Error(`Discord ${method} ${path}: ${res.status} ${await res.text()}`), { status: res.status });
  return res.status === 204 ? null : res.json();
}

/** 하위 명령어까지 펼친 옵션 값. */
export function options(it) {
  let list = it.data.options ?? [];
  let sub;
  if (list[0]?.type === 1) [sub, list] = [list[0].name, list[0].options ?? []];
  return { sub, ...Object.fromEntries(list.map((o) => [o.name, o.value])) };
}

export const nameOf = ({ user, nick }) => nick || user.global_name || user.username;
export const escapeMd = (s) => s.replace(/[\\*_~`|>#[\]()]/g, "\\$&");

const hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));

export async function verified(request, body, publicKey) {
  const sig = request.headers.get("x-signature-ed25519");
  const ts = request.headers.get("x-signature-timestamp");
  if (!sig || !ts) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(publicKey), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
  } catch {
    return false;
  }
}
