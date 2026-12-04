#!/bin/zsh
# Open the Professional Hub dashboard, starting its server first if it isn't running.
# Used by the "Professional Hub" desktop app (see README); also fine to run by hand.
HUB="${0:A:h:h}"
PORT="${HUB_PORT:-4321}"
URL="http://localhost:$PORT"
LOG="$HOME/Library/Logs/professional-hub.log"
export PATH="/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

up() { curl -s -o /dev/null --max-time 1 http://127.0.0.1:$PORT/ }

if ! up; then
  cd "$HUB" || exit 1
  nohup npm run dashboard >"$LOG" 2>&1 &
  for i in {1..120}; do up && break; sleep 0.5; done
  if ! up; then
    osascript -e "display alert \"Professional Hub didn't start\" message \"See $LOG for details.\""
    exit 1
  fi
fi
open "$URL"
