// 기능을 추가하려면 이 폴더에 파일을 만들고 아래 목록에 넣는다.
// 파일은 commands, onCommand, onButton, onModal, onTick(1분마다) 중 필요한 것만 내보내면 된다.
import * as board from "./board.js";
import * as study from "./study.js";
import * as post from "./post.js";
import * as dday from "./dday.js";
import * as guide from "./guide.js";
import * as weekly from "./weekly.js";
import * as rooms from "./rooms.js";

const features = [board, study, post, dday, guide, weekly, rooms];

export const commands = features.flatMap((f) => f.commands ?? []);
export const onCommand = Object.assign({}, ...features.map((f) => f.onCommand));
export const onButton = Object.assign({}, ...features.map((f) => f.onButton));
export const onModal = Object.assign({}, ...features.map((f) => f.onModal));
export const ticks = features.flatMap((f) => f.onTick ?? []);
