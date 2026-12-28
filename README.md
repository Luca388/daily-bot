# daily-briefing

매일 아침 GeekNews, 국내 보안, 대회 소식을 모아 Gemini로 요약하고 디스코드로 보냅니다.
GitHub Actions에서 돌고, 파이썬 기본 기능만 씁니다.

## 동작
- 3시간마다 GeekNews와 보안 매체 RSS를 모읍니다(AI 안 씀). RSS에는 최근 글만 있기 때문입니다.
- 매일 10:13(한국 시간)에 Gemini를 불러 카드 5장으로 보냅니다. GitHub 사정으로 늦어질 수 있고, 빠지면 12:17 실행이 대신 보냅니다.
- 유출 기사는 본문을, 공모전은 공고 내용을 읽어 Gemini에 넘기고, GeekNews·보안·공모전을 나눠서 요약합니다.
- 링크와 날짜는 수집한 값을 코드가 넣고, Gemini는 항목 선택과 설명만 맡습니다.
- Gemini가 실패하거나 무료 한도를 넘으면 그 분야는 제목과 일정만 보냅니다. 호출은 하루 최대 10번입니다.

## 설정 (Settings > Secrets and variables > Actions)
| 종류 | 이름 | 내용 |
|---|---|---|
| Secret | `GEMINI_API_KEY` | Google AI Studio 키 |
| Secret | `DISCORD_WEBHOOK_URL` | 디스코드 채널 웹후크 URL |
| Variable (선택) | `GEMINI_MODEL` | 먼저 써 볼 모델 이름. 기본은 `gemini-4-neon`(유료), 안 되면 `gemini-helium`과 Flash-Lite 순서 |

멘션 대상은 `.github/workflows/briefing.yml`의 `DISCORD_USER_ID`입니다.

## 직접 실행
- GitHub: Actions > 매일 브리핑 > Run workflow
- PC에서 보내지 않고 확인: `python3 briefing.py preview --no-ai`
- 테스트: `python3 -m unittest discover -s tests`

자료: GeekNews, 데일리시큐, 지디넷코리아, CISA KEV, KISA 보호나라, Google 뉴스, Codeforces, AtCoder, CTFtime, 링커리어, 위비티
