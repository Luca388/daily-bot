// 현황판에 쓸 프로필 사진을 만들어 저장한다. 처음 공부방에 들어왔을 때와 사진을 바꿨을 때만 만든다.
import { make } from "../face.js";

const CDN = "https://cdn.discordapp.com";
const photo = (id, avatar) =>
  avatar ? `${CDN}/avatars/${id}/${avatar}.png?size=96` : `${CDN}/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`;

/** 사진이 없거나 바뀐 사람 한 명의 사진을 만든다. 만들었으면 true. people: [{ user_id, avatar: 지금 사진 번호, face: 저장한 번호, missing: 그림이 없는지 }], tick: 지금(분) */
export async function saveFace(env, people, tick) {
  try {
    // 만들다가 멈췄으면 10분마다 다시 해 본다.
    const p = people.find((p) => p.face !== (p.avatar ?? "") || (p.missing && tick % 10 === 5));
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
