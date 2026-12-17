#!/bin/bash
# PreToolUse hook: ask before an AWS MCP call that names a production profile
# (any profile name containing prod or demo).
# Calls without aws_profile use the first profile in AWS_MCP_PROXY_PROFILES (non-prod) and pass through.
profile=$(jq -r '.tool_input.aws_profile // empty')
case "$(printf '%s' "$profile" | tr '[:upper:]' '[:lower:]')" in
  *prod*|*demo*)
    jq -n --arg p "$profile" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: ("AWS MCP call targets production profile " + $p)}}'
    ;;
esac
exit 0
