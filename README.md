# daily-bot

디스코드 서버에서 쓰는 봇입니다. 두 부분이 따로 돌아갑니다.
- [`bot/`](bot/README.md): 공부시간, 잔디, 디데이 (Cloudflare Workers)
- `briefing.py`: 아침 뉴스 브리핑 (리눅스 서버 cron)

아래는 브리핑 설명입니다.

매일 아침 GeekNews, 국내 보안, 대회 소식을 모아 Gemini로 요약하고 디스코드로 보냅니다.
리눅스 서버에서 cron으로 돌고, 파이썬 3.9 이상만 있으면 됩니다. 따로 설치할 패키지는 없습니다.

## 설치
```
git clone https://github.com/Luca388/daily-bot.git
cd daily-bot
./server.sh install
```
설치 중에 물어보는 것은 세 가지입니다. 값은 이 폴더의 `.env`에만 저장되고 깃에 올라가지 않습니다.
- Gemini API 키: Google AI Studio의 API 키 화면
- 디스코드 웹후크 URL: 채널 설정 > 연동 > 웹후크
- 멘션할 디스코드 ID (선택)

9시가 지난 뒤 설치하면 다음 실행 때(3시간 안, 자정 전이면) 그날 브리핑이 옵니다.

## 관리
| 명령 | 하는 일 |
|---|---|
| `./server.sh status` | 켜져 있는지와 최근 로그 보기 |
| `./server.sh remove` | 자동 실행 끄기 |
| `python3 briefing.py preview` | 보내지 않고 화면에 출력 (Gemini 사용) |
| `python3 briefing.py preview --no-ai` | Gemini 없이 화면에 출력 |
| `python3 briefing.py brief` | 지금 바로 보내기 |
| `git pull` | 새 코드 받기 |
| `python3 -m unittest discover -s tests` | 테스트 |

## 동작
- 3시간마다 GeekNews와 보안 매체 RSS를 모읍니다(AI 안 씀). RSS에는 최근 글만 있기 때문입니다.
- 한국 시간 오전 9시가 지나고 처음 도는 실행이 카드 5장을 보냅니다. 하루에 한 번만 보내고, 실패하면 3시간 뒤 다시 시도합니다.
- 유출 기사는 본문을, 공모전은 공고 내용을 읽어 Gemini에 넘기고, GeekNews·보안·공모전을 나눠서 요약합니다.
- 링크와 날짜는 수집한 값을 코드가 넣고, Gemini는 항목 선택과 설명만 맡습니다.
- 유출 사고와 사건을 다룬 GeekNews 글은 Google 뉴스에서 다시 찾아 처음 보도된 날과 보도 매체 수를 셉니다. 예전 사건은 새로 바뀐 것이 있을 때만 `(추가)`를 붙여 싣고, 없으면 뺍니다.
- 설명에 자료에 없는 숫자가 있으면 한 번 고쳐 쓰게 하고, 그래도 남으면 그 문장을 뺍니다.
- 같은 공모전의 마감이 사이트마다 다르면 이른 쪽을 쓰고 다르다고 적습니다.
- Gemini가 실패하거나 한도를 넘으면 그 분야는 제목과 일정만 보냅니다. 호출은 하루 최대 10번입니다(`briefing.py`의 `MAX_GEMINI_CALLS_PER_DAY`).
- 모델은 `gemini-4-neon`(유료), `gemini-helium`, Flash-Lite 순서로 씁니다. 먼저 써 볼 모델은 `.env`에 `GEMINI_MODEL=이름`을 넣어 바꿉니다.

자료: GeekNews, 데일리시큐, 보안뉴스, 지디넷코리아, CISA KEV, KISA 보호나라, Google 뉴스, Codeforces, AtCoder, CTFtime, 링커리어, 위비티
