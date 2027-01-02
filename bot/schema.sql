CREATE TABLE IF NOT EXISTS members (
  user_id TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  joined  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS boards (
  day        TEXT PRIMARY KEY,
  message_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_ddays (
  user_id TEXT NOT NULL,  -- 넣은 사람. 누가 넣었는지 적기 전의 것은 빈 글자.
  name    TEXT NOT NULL,
  day     TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);
-- 누가 넣었는지 적지 않던 예전 표에서 옮긴다. 다시 돌려도 지운 것이 살아나지 않게 비운다.
CREATE TABLE IF NOT EXISTS ddays (name TEXT PRIMARY KEY, day TEXT NOT NULL);
INSERT OR IGNORE INTO user_ddays (user_id, name, day) SELECT '', name, day FROM ddays;
DELETE FROM ddays;
CREATE TABLE IF NOT EXISTS study (
  user_id   TEXT NOT NULL,
  day       TEXT NOT NULL,     -- 한국 날짜, YYYY-MM-DD
  minutes   INTEGER NOT NULL,
  last_tick INTEGER NOT NULL,  -- 마지막으로 더한 때(분 단위). 같은 분을 두 번 더하지 않는다.
  PRIMARY KEY (user_id, day)
);
-- 1분마다 오늘 기록을 찾는다. 없으면 쌓인 기록을 매번 전부 읽어 D1 무료 한도를 넘길 수 있다.
CREATE INDEX IF NOT EXISTS study_day ON study (day);
CREATE TABLE IF NOT EXISTS usage (
  user_id TEXT PRIMARY KEY,
  hour    INTEGER NOT NULL,  -- 마지막으로 쓴 시각(시간 단위)
  count   INTEGER NOT NULL   -- 그 시간에 쓴 명령어와 버튼 횟수
);
CREATE TABLE IF NOT EXISTS weeklies (
  week TEXT PRIMARY KEY  -- 결과를 올린 주의 월요일. 두 번 올리지 않는다.
);
CREATE TABLE IF NOT EXISTS goals (
  user_id TEXT PRIMARY KEY,
  minutes INTEGER NOT NULL  -- 하루 목표
);
DROP TABLE IF EXISTS rooms;  -- 방 하나만 만들던 때의 표
CREATE TABLE IF NOT EXISTS study_rooms (
  focus_id    TEXT PRIMARY KEY,      -- 집중
  rest_id     TEXT NOT NULL,         -- 휴식
  category_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  owner_id    TEXT NOT NULL UNIQUE,  -- 한 사람이 방 하나
  seen_tick   INTEGER NOT NULL       -- 마지막으로 사람이 있던 때(분 단위)
);
CREATE TABLE IF NOT EXISTS idle (
  user_id   TEXT PRIMARY KEY,
  last_tick INTEGER NOT NULL  -- 방에 있지만 화면공유와 캠이 꺼져 있던 마지막 때(분 단위)
);
CREATE TABLE IF NOT EXISTS faces (
  user_id TEXT PRIMARY KEY,
  avatar  TEXT,  -- 디스코드가 붙인 사진 번호. 바뀌면 새로 만든다. 기본 사진이면 빈 글자.
  data    TEXT   -- src/face.js의 make가 만든 그림
);
