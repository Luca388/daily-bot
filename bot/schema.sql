CREATE TABLE IF NOT EXISTS members (
  user_id TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  joined  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checkins (
  user_id TEXT NOT NULL,
  day     TEXT NOT NULL,   -- 한국 날짜, YYYY-MM-DD
  time    TEXT NOT NULL,   -- 한국 시각, HH:MM
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS boards (
  day        TEXT PRIMARY KEY,
  message_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ddays (
  name TEXT PRIMARY KEY,
  day  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study (
  user_id   TEXT NOT NULL,
  day       TEXT NOT NULL,
  minutes   INTEGER NOT NULL,
  last_tick INTEGER NOT NULL,  -- 마지막으로 더한 때(분 단위). 같은 분을 두 번 더하지 않는다.
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS weeklies (
  week TEXT PRIMARY KEY  -- 결과를 올린 주의 월요일. 두 번 올리지 않는다.
);
