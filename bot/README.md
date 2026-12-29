# 데일리 로그 봇

데일리 로그 디스코드 서버의 브리핑봇에 공부시간, 잔디, 디데이 기능을 붙입니다. Cloudflare Workers에서 돌아가서 컴퓨터나 서버를 켜 둘 필요가 없습니다.

매일 아침 브리핑은 지금처럼 Claude 예약 작업이 같은 봇 계정으로 올립니다. 이 코드와 따로 돌아서 서로 영향을 주지 않습니다.

| 기능 | 하는 일 | 쓸 수 있는 사람 |
|---|---|---|
| 현황판 | 매일 밤 12시(한국 시간)에 `#공부현황`에 올라옴. `참여 · 내 기록`을 처음 누르면 참여, 다음부터는 본인에게만 기록과 잔디가 보임. 누가 지금 공부 중인지도 표시 | 모두 |
| 공부시간 | 음성방 `집중`에 들어가 화면공유나 캠을 켠 시간을 1분 단위로 잼. 꺼져 있으면 현황판에 `⏸️`로 표시. 하루 10분을 넘기면 공부한 날로 침 | 버튼이나 `/내기록`을 한 번 쓴 사람 |
| 방 만들기 | 현황판 버튼으로 집중과 휴식이 든 공부방 카테고리를 만듦. 이름과 인원은 방 안의 버튼으로 바꾸고, 5분 비면 없어짐 | 모두 |
| `/내기록` | 오늘, 이번 주, 이번 달 공부시간과 잔디 | 모두 |
| `/목표` | 하루 목표 시간을 정함. 현황판과 주간 결과에 얼마나 채웠는지 보임 | 모두 |
| `/순위` | 기간별 공부시간 순위 | 모두 |
| 주간 결과 | 월요일 밤 12시(일요일에서 넘어갈 때)에 지난주 공부시간과 공부한 날을 `#공부현황`에 올림 | 자동 |
| `/디데이` | 시험이나 마감을 추가, 삭제, 목록. 현황판에 같이 보임 | 모두 |
| `/이용방법` | `#이용방법` 채널에 올린 봇 글을 부른 사람에게만 보여줌. 글이 없으면 `src/templates.js`의 양식 | 모두 |
| `/글쓰기` | 봇 이름으로 글을 올림. 이용방법 양식이 들어 있음 | 서버 관리 권한 |
| 봇 글 고치기 | `/글쓰기`로 쓴 글을 우클릭 → 앱에서 고침 | 서버 관리 권한 |
| `/현황판` | 오늘 현황판을 다시 올림 | 서버 관리 권한 |

잔디는 10분을 넘기면 칠해지고 1시간, 3시간, 5시간을 넘길 때마다 진해집니다.

## 설치

Node.js 22.2 이상과 Cloudflare 계정(무료)이 필요합니다.

### 1. 설정 채우기

`wrangler.example.toml`을 `wrangler.toml`로 복사하고 값을 채웁니다. 서버와 채널 ID는 디스코드 설정 → 고급 → 개발자 모드를 켠 뒤 우클릭 → ID 복사하기로, Application ID와 Public Key는 [개발자 페이지](https://discord.com/developers/applications)의 봇 **General Information**에서 볼 수 있습니다.

`.dev.vars.example`을 `.dev.vars`로 복사하고 브리핑봇 토큰을 넣습니다. `wrangler.toml`과 `.dev.vars`는 깃에 올라가지 않습니다.

토큰을 따로 적어 두지 않았다면 개발자 페이지의 **Bot** 메뉴에서 **Reset Token**으로 새로 받습니다. **이때 예전 토큰은 바로 못 쓰게 되므로, Claude 예약 작업이 쓰는 환경의 토큰도 새 것으로 바꿔야 아침 브리핑이 끊기지 않습니다.**

### 2. Cloudflare에 올리기

```sh
npm install
npx wrangler login                     # 브라우저가 열리면 로그인하고 허용
npx wrangler d1 create daily-log       # 나온 database_id를 wrangler.toml에 넣기
npm run db:remote                      # 표 만들기
npm run register                       # 잔디 이모지와 명령어 등록
npm run deploy                         # 끝나면 https://....workers.dev 주소가 나옴
npx wrangler secret put DISCORD_BOT_TOKEN
```

`register`에서 `Missing Access`가 나오면 `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&permissions=0&scope=bot+applications.commands`의 `APPLICATION_ID`를 바꿔 연 주소로 서버에 다시 추가한 뒤 실행합니다. 원래 있던 봇은 그대로 있습니다.

### 3. 연결하기

개발자 페이지 **General Information**의 **Interactions Endpoint URL**에 `workers.dev` 주소를 넣고 저장합니다. 저장되면 연결된 것입니다.

`방 만들기`를 쓰려면 봇 역할에 서버 전체 **채널 관리** 권한을 줍니다. 카테고리를 새로 만들려면 서버 전체 권한이 필요합니다. 봇은 자기가 만든 방만 고치고 지웁니다.

토큰을 넣고 1~2분 안에 첫 현황판이 자동으로 올라옵니다. `/글쓰기`에서 채널은 `#이용방법`, 양식은 `이용방법`을 골라 안내 글도 올립니다.

## 바꾸고 싶을 때

- 서버, 채널: `wrangler.toml`
- 공부한 날로 치는 시간과 잔디가 진해지는 시간: `src/logic.js`의 `LEVEL_MINUTES`
- `/글쓰기` 양식: `src/templates.js`
- 한 사람이 1시간에 쓸 수 있는 횟수: `src/limit.js`의 `PER_HOUR`
- 새 기능: `src/features/`에 파일을 만들고 `src/features/index.js` 목록에 추가

고친 뒤에는 `npm test`를 돌리고 `npm run db:remote && npm run register && npm run deploy`를 실행합니다. 바뀐 게 없는 단계는 그냥 지나갑니다.

## 한계

- 화면공유나 캠이 켜졌는지만 보고, 무엇을 보여주는지는 알 수 없습니다.
- 공부시간은 최근에 가입한 40명까지 잽니다(Cloudflare 무료 요금제 제한).
- 명령어와 버튼은 한 사람이 1시간에 60번까지 쓸 수 있습니다. 공부시간을 재는 것과는 상관없습니다.
- 채팅 내용은 읽지 못합니다.
- 만든 방이 비었는지는 참여한 사람만 보고 판단합니다. 참여하지 않은 사람만 있으면 빈 방으로 보고 지웁니다.

오류는 `npx wrangler tail`로 봅니다.
