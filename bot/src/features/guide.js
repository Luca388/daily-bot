// 이용방법을 부른 사람에게만 보여준다. 내용은 /글쓰기의 '이용방법' 양식과 같다.
import { COLOR, reply } from "../discord.js";
import { TEMPLATES } from "../templates.js";

export const commands = [{ name: "이용방법", description: "이 서버 쓰는 법을 봐요 (나만 보여요)" }];

export const onCommand = {
  이용방법(it, env) {
    const { title, body } = TEMPLATES.이용방법(env);
    return reply({ embeds: [{ title, description: body, color: COLOR }], flags: 64 });
  },
};
