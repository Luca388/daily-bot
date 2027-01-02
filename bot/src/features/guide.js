// #이용방법에 올린 봇 글을 부른 사람에게만 보여준다. 글을 못 찾으면 /글쓰기의 '이용방법' 양식을 보여준다.
import { api, COLOR, reply } from "../discord.js";
import { JOIN } from "../logic.js";
import { TEMPLATES } from "../templates.js";

const NAME = "이용방법"; // 채널 이름이자 글 제목에 들어 있는 말

export const commands = [{ name: NAME, description: "이 서버 쓰는 법을 봐요 (나만 보여요)" }];

export const onCommand = {
  async 이용방법(it, env) {
    const { title, description } = (await posted(env).catch(console.error)) ?? template(env);
    return reply({ embeds: [{ title, description, color: COLOR }], components: [{ type: 1, components: [JOIN] }], flags: 64 });
  },
};

const template = (env) => {
  const { title, body } = TEMPLATES[NAME](env);
  return { title, description: body };
};

/** 채널에 있는 가장 최근 이용방법 글. 없으면 undefined. */
async function posted(env) {
  const channel = (await api(env, "GET", `/guilds/${env.GUILD_ID}/channels`)).find((c) => c.type === 0 && c.name === NAME);
  if (!channel) return;
  const messages = await api(env, "GET", `/channels/${channel.id}/messages?limit=50`);
  return messages.find((m) => m.author.id === env.DISCORD_APP_ID && m.embeds[0]?.title?.includes(NAME))?.embeds[0];
}
