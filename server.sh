#!/usr/bin/env bash
# 서버 자동 실행 관리: ./server.sh install | status | remove
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
DIR=$PWD
MARK="# daily-briefing"

die() { echo "오류: $*" >&2; exit 1; }

# 다른 예약을 지우지 않도록, 목록을 읽지 못하면 멈춘다
other_jobs() {
    local out
    if out=$(LC_ALL=C crontab -l 2>&1); then
        printf '%s\n' "$out" | grep -vF "$MARK" || true
    elif [[ $out != *"no crontab"* ]]; then
        die "crontab을 읽지 못했습니다: $out"
    fi
}

make_env() {
    local key hook user
    echo "입력하는 키와 URL은 화면에 보이지 않습니다."
    read -rsp "Gemini API 키: " key; echo
    read -rsp "디스코드 웹후크 URL: " hook; echo
    read -rp "멘션할 디스코드 ID (없으면 엔터): " user
    [[ $key =~ ^[A-Za-z0-9._-]+$ ]] || die "Gemini 키 형식이 다릅니다"
    [[ $hook =~ ^https://([a-z]+\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$ ]] || die "웹후크 URL 형식이 다릅니다"
    [[ $user =~ ^[0-9]*$ ]] || die "디스코드 ID는 숫자입니다"
    (umask 077; printf 'GEMINI_API_KEY=%s\nDISCORD_WEBHOOK_URL=%s\nDISCORD_USER_ID=%s\n' "$key" "$hook" "$user" > .env)
}

install_job() {
    command -v crontab > /dev/null || die "cron이 없습니다. 우분투라면 sudo apt install cron"
    local py jobs hour minute
    py=$(command -v python3) || die "python3가 없습니다"
    "$py" -c 'import sys; sys.exit(sys.version_info < (3, 9))' || die "파이썬 3.9 이상이 필요합니다"
    [[ $DIR != *[%\']* ]] || die "폴더 경로에 % 나 따옴표가 있으면 안 됩니다"
    [[ -f .env ]] || make_env
    chmod 600 .env
    "$py" briefing.py models > /dev/null || die "Gemini 키를 확인하지 못했습니다. 키가 틀렸으면 .env를 지우고 다시 해 보세요"
    # 서버 시간대가 달라도 한국 시간 9시에 맞춘다
    read -r hour minute < <(date -d '09:00 +0900' '+%-H %-M')
    jobs=$(other_jobs)
    { [[ -z $jobs ]] || printf '%s\n' "$jobs"
      echo "$minute $((hour % 3))-23/3 * * * cd '$DIR' && '$py' briefing.py auto >> briefing.log 2>&1 $MARK"
    } | crontab -
    echo "설치했습니다. 매일 한국 시간 오전 9시에 보냅니다."
}

case "${1:-}" in
    install) install_job ;;
    status)
        LC_ALL=C crontab -l 2> /dev/null | grep -F "$MARK" || echo "자동 실행이 꺼져 있습니다"
        [[ ! -f briefing.log ]] || tail -n 25 briefing.log ;;
    remove)
        jobs=$(other_jobs)
        printf '%s' "${jobs:+$jobs$'\n'}" | crontab -
        echo "자동 실행을 껐습니다. 코드와 .env는 그대로 있습니다." ;;
    *) echo "사용법: ./server.sh install | status | remove"; exit 1 ;;
esac
