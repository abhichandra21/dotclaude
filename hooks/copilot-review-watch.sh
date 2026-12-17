#!/bin/bash
# PostToolUse hook (async, rewakes Claude). After a PR is created, waits up to
# WINDOW_MIN minutes for a GitHub Copilot review, but only for PRs authored by
# $COPILOT_WATCH_AUTHOR. Exit 2 wakes Claude with the stderr message; exit 0 stays silent.
WINDOW_MIN=20
POLL_SEC="${POLL_SEC:-60}"
AUTHOR="${COPILOT_WATCH_AUTHOR:-your-github-username}"
COPILOT_REVIEWER="copilot-pull-request-reviewer[bot]"

input="$(cat)"
tool="$(printf '%s' "$input" | jq -r '.tool_name // empty')"

case "$tool" in
  Bash)
    cmd="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"
    printf '%s' "$cmd" | grep -Eq 'gh pr create|gh api[^|;&]*/pulls([^/0-9]|$)' || exit 0
    ;;
  mcp__github__create_pull_request) ;;
  *) exit 0 ;;
esac

url="$(printf '%s' "$input" | jq -r '.tool_response | tostring' \
  | grep -Eo 'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+' | head -1)"
[ -n "$url" ] || exit 0
repo="$(printf '%s' "$url" | sed -E 's#https://github.com/([^/]+/[^/]+)/pull/.*#\1#')"
num="${url##*/}"

export GH_TOKEN="$GITHUB_TOKEN"
login="$(gh api "repos/$repo/pulls/$num" --jq .user.login 2>/dev/null)"
[ "$login" = "$AUTHOR" ] || exit 0

deadline=$(( $(date +%s) + WINDOW_MIN * 60 ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  sleep "$POLL_SEC"
  review="$(gh api "repos/$repo/pulls/$num/reviews" \
    --jq "[.[] | select(.user.login == \"$COPILOT_REVIEWER\")] | last // empty | {id, submitted_at}" 2>/dev/null)"
  if [ -n "$review" ]; then
    rid="$(printf '%s' "$review" | jq -r .id)"
    when="$(printf '%s' "$review" | jq -r .submitted_at)"
    n="$(gh api "repos/$repo/pulls/$num/comments" \
      --jq "[.[] | select(.pull_request_review_id == $rid)] | length" 2>/dev/null)"
    echo "GitHub Copilot reviewed $repo#$num at $when (UTC) with ${n:-?} inline comment(s). Read the review and its comments (gh api repos/$repo/pulls/$num/reviews and /comments), check each finding against the code, and tell the user before changing anything." >&2
    exit 2
  fi
done
echo "No GitHub Copilot review on $repo#$num within $WINDOW_MIN minutes of opening it; the watch stopped. Tell the user." >&2
exit 2
