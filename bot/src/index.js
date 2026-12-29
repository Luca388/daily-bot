import { say, verified } from "./discord.js";
import { onButton, onCommand, onModal, ticks } from "./features/index.js";

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("daily-log-bot");
    const body = await request.text();
    if (!(await verified(request, body, env.DISCORD_PUBLIC_KEY)))
      return new Response("bad signature", { status: 401 });

    const it = JSON.parse(body);
    if (it.type === 1) return Response.json({ type: 1 });
    if (it.guild_id !== env.GUILD_ID) return say("이 서버에서는 쓸 수 없어요.");

    // 버튼과 입력창의 custom_id는 "이름:값" 꼴이다.
    const [id, arg] = (it.data.custom_id ?? "").split(/:(.*)/s);
    const handler = { 2: onCommand[it.data.name], 3: onButton[id], 5: onModal[id] }[it.type];
    if (!handler) return say("모르는 요청이에요.");
    try {
      return await handler(it, env, ctx, arg);
    } catch (e) {
      console.error(e);
      return say(
        e.status === 403 || e.status === 404
          ? "그 채널에 글을 못 써요. 봇에게 채널 보기, 메시지 보내기, 링크 첨부 권한이 있는지 확인해 주세요."
          : "문제가 생겼어요. 잠시 뒤에 다시 해 주세요.",
      );
    }
  },

  async scheduled(event, env) {
    for (const run of ticks) {
      try {
        await run(env, event.scheduledTime);
      } catch (e) {
        console.error(e); // 하나가 실패해도 나머지는 돌린다.
      }
    }
  },
};
