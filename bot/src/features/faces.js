// 현황판에 쓸 프로필 사진을 만들어 저장한다. 처음 공부방에 들어왔을 때와 사진을 바꿨을 때만 만든다.
import { make } from "../face.js";

const CDN = "https://cdn.discordapp.com";
const photo = (id, avatar) =>
  avatar ? `${CDN}/avatars/${id}/${avatar}.png?size=96` : `${CDN}/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`;

/** 사진이 없거나 바뀐 사람 한 명의 사진을 만든다. 만들었으면 true. people: [{ user_id, avatar }], tick: 지금(분) */
export async function saveFace(env, people, tick) {
  if (!people.length) return false;
  try {
    const { results } = await env.DB.prepare("SELECT user_id, avatar, data IS NULL AS missing FROM faces WHERE user_id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(people.map((p) => p.user_id))).all();
    const known = new Map(results.map((r) => [r.user_id, r]));
    const p = people.find((p) => {
      const old = known.get(p.user_id);
      return old?.avatar !== (p.avatar ?? "") || (old.missing && tick % 10 === 5); // 만들다가 멈췄으면 10분마다 다시 해 본다.
    });
    if (!p) return false;
    // 먼저 적어 두어 만들다가 멈춰도 매분 다시 하지 않게 한다. 전에 만든 사진은 새로 만들 때까지 그대로 쓴다.
    const mark = (avatar) => env.DB.prepare("INSERT INTO faces (user_id, avatar) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET avatar = ?2").bind(p.user_id, avatar).run();
    await mark(p.avatar ?? "");
    const res = await fetch(photo(p.user_id, p.avatar)).catch(() => null);
    if (!res?.ok) {
      await mark(null); // 못 받았으면 다음에 다시 해 본다.
      return false;
    }
    const data = await make(new Uint8Array(await res.arrayBuffer()));
    await env.DB.prepare("UPDATE faces SET data = ?2 WHERE user_id = ?1").bind(p.user_id, data).run();
    return true;
  } catch (e) {
    console.error(e); // 사진이 없어도 시간은 잰다.
    return false;
  }
}
