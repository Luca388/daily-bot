// 한 사람이 1시간에 쓸 수 있는 명령어와 버튼 횟수를 제한한다. 매시 정각에 다시 센다.
export const PER_HOUR = 60;

/** 이번 요청을 받아도 되면 true. 막힌 요청은 DB에 쓰지 않는다. */
export async function allowed(env, userId, now = Date.now()) {
  const hour = Math.floor(now / 3_600_000);
  try {
    const { meta } = await env.DB.prepare(
      `INSERT INTO usage (user_id, hour, count) VALUES (?1, ?2, 1)
       ON CONFLICT (user_id) DO UPDATE SET count = CASE WHEN hour = ?2 THEN count + 1 ELSE 1 END, hour = ?2
       WHERE hour <> ?2 OR count < ?3`,
    ).bind(userId, hour, PER_HOUR).run();
    return meta.changes > 0;
  } catch (e) {
    console.error(e); // 세지 못했다고 봇까지 멈추지는 않는다.
    return true;
  }
}

export const minutesLeft = (now = Date.now()) => 60 - Math.floor((now / 60_000) % 60);
