#!/bin/sh
# installed by herdr
# managed by herdr; reinstalling or updating the integration overwrites this file.
# add custom hooks beside this file instead of editing it.
# HERDR_INTEGRATION_ID=vibe
# HERDR_INTEGRATION_VERSION=2

set -eu

action="${1:-}"
case "$action" in
  session|working|blocked|idle) ;;
  *) exit 0 ;;
esac

[ "${HERDR_ENV:-}" = "1" ] || exit 0
[ -n "${HERDR_SOCKET_PATH:-}" ] || exit 0
[ -n "${HERDR_PANE_ID:-}" ] || exit 0
command -v python3 >/dev/null 2>&1 || exit 0

python3 -c '
import json
import os
import socket
import sys
import time

action = sys.argv[1]
try:
    payload = json.load(sys.stdin)
except Exception:
    payload = {}
if not isinstance(payload, dict):
    payload = {}


def first_text(*keys):
    for key in keys:
        value = payload.get(key)
        if isinstance(value, str) and value:
            return value
    return None


# Backstop: the hooks.toml entries already dispatch these events, so a payload
# naming any other one means the action argument was wired wrong. Ignoring it
# keeps a misconfiguration from reporting a wrong state.
expected_events = {
    "session": {"session_start"},
    "working": {"pre_agent", "pre_llm", "pre_tool", "post_tool"},
    "blocked": {"notification"},
    "idle": {"notification", "post_agent", "session_end"},
}
event = first_text("hook_event_name", "hookEventName")
if event is None or event not in expected_events[action]:
    raise SystemExit(0)

notification_type = first_text("notification_type", "notificationType")
if event == "notification":
    notification_types = {
        "blocked": {"approval_requested", "question_asked"},
        "idle": {"turn_completed", "turn_failed"},
    }.get(action)
    if notification_types is not None and notification_type not in notification_types:
        raise SystemExit(0)

session_id = first_text("session_id", "sessionId")
if action == "session" and session_id is None:
    raise SystemExit(0)

seq = time.time_ns()
params = {
    "pane_id": os.environ["HERDR_PANE_ID"],
    "source": "herdr:vibe",
    "agent": "vibe",
    "seq": seq,
}
if action == "session":
    method = "pane.report_agent_session"
    params["agent_session_id"] = session_id
    source = first_text("source")
    if source is not None:
        params["session_start_source"] = source
else:
    method = "pane.report_agent"
    params["state"] = action
    if session_id is not None:
        params["agent_session_id"] = session_id

request = json.dumps({"id": f"herdr:vibe:{seq}", "method": method, "params": params})
try:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(0.5)
        client.connect(os.environ["HERDR_SOCKET_PATH"])
        client.sendall((request + "\n").encode())
        client.recv(4096)
except Exception:
    pass
' "$action" 2>/dev/null || true
