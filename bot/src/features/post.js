// 봇 이름으로 글을 쓰고 고친다.
import { api, COLOR, options, say } from "../discord.js";
import { JOIN } from "../logic.js";
import { TEMPLATES } from "../templates.js";

export const commands = [
  {
    name: "글쓰기",
    description: "봇이 대신 글을 올려요",
    default_member_permissions: "32",
    options: [
      { type: 7, name: "채널", description: "올릴 채널 (안 고르면 지금 채널)", channel_types: [0, 5] },
      {
        type: 3, name: "양식", description: "미리 써 둔 글에서 시작하기",
        choices: Object.keys(TEMPLATES).map((name) => ({ name, value: name })),
      },
    ],
  },
  { type: 3, name: "봇 글 고치기", default_member_permissions: "32" },
];

const modal = (custom_id, title, draft = {}) =>
  Response.json({
    type: 9,
    data: {
      custom_id, title,
      components: [
        { type: 1, components: [{ type: 4, custom_id: "title", label: "제목", style: 1, max_length: 256, required: false, value: draft.title ?? "" }] },
        { type: 1, components: [{ type: 4, custom_id: "body", label: "내용", style: 2, max_length: 4000, required: true, value: draft.body ?? "" }] },
      ],
    },
  });

export const onCommand = {
  글쓰기(it, env) {
    const { 채널, 양식 } = options(it);
    return modal(`post:${채널 ?? it.channel_id}`, "봇으로 글쓰기", TEMPLATES[양식]?.(env));
  },
  async "봇 글 고치기"(it, env) {
    const msg = it.data.resolved.messages[it.data.target_id];
    const [embed] = msg.embeds;
    const isBoard = await env.DB.prepare("SELECT 1 FROM boards WHERE message_id = ?1").bind(msg.id).first();
    if (msg.author.id !== env.DISCORD_APP_ID || !embed || embed.author || isBoard)
      return say("`/글쓰기`로 올린 글만 고칠 수 있어요.");
    return modal(`edit:${it.channel_id}/${msg.id}`, "봇 글 고치기", { title: embed.title, body: embed.description });
  },
};

export const onModal = {
  async post(it, env, ctx, channel) {
    await api(env, "POST", `/channels/${channel}/messages`, content(it));
    return say(`<#${channel}>에 올렸어요. 고치려면 글을 우클릭(폰에서는 길게)해서 **앱 → 봇 글 고치기**를 누르세요.`);
  },
  async edit(it, env, ctx, target) {
    const [channel, message] = target.split("/");
    await api(env, "PATCH", `/channels/${channel}/messages/${message}`, content(it));
    return say("고쳤어요.");
  },
};

function content(it) {
  const v = Object.fromEntries(it.data.components.map((row) => [row.components[0].custom_id, row.components[0].value]));
  return {
    embeds: [{ title: v.title || undefined, description: v.body, color: COLOR }],
    // 이용방법 글에는 참여 버튼을 단다. 공부 채널이 아직 안 보이는 사람도 누를 수 있다.
    ...(v.title.includes("이용방법") && { components: [{ type: 1, components: [JOIN] }] }),
  };
}
