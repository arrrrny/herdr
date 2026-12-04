# installed by herdr
# managed by herdr; reinstalling or updating the integration overwrites this file.
# add custom hooks beside this file instead of editing it.
# HERDR_INTEGRATION_ID=vibe
# HERDR_INTEGRATION_VERSION=2

param([string]$Action = "")

if (@("session", "working", "blocked", "idle") -notcontains $Action) { exit 0 }
if ($env:HERDR_ENV -ne "1") { exit 0 }
if ([string]::IsNullOrWhiteSpace($env:HERDR_PANE_ID)) { exit 0 }

# Read hook input as raw bytes so UTF-8 payloads decode correctly even when the
# console input code page is not UTF-8 (for example CP949 on Korean Windows).
$stdinReader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$inputText = $stdinReader.ReadToEnd()
try {
    $payload = if ([string]::IsNullOrWhiteSpace($inputText)) { $null } else { $inputText | ConvertFrom-Json }
} catch {
    $payload = $null
}

$event = if ($null -ne $payload -and $payload.hook_event_name -is [string]) {
    $payload.hook_event_name
} else {
    $null
}
# The hooks.toml entries dispatch these events, so a payload naming any other
# one means the action argument was wired wrong. Ignoring it keeps a
# misconfiguration from reporting a wrong state.
$expectedEvents = @{
    "session" = @("session_start")
    "working" = @("pre_agent", "pre_llm", "pre_tool", "post_tool")
    "blocked" = @("notification")
    "idle"    = @("notification", "post_agent", "session_end")
}
if ($null -eq $event -or $expectedEvents[$Action] -notcontains $event) { exit 0 }

if ($event -eq "notification") {
    $notificationType = if ($payload.notification_type -is [string]) {
        $payload.notification_type
    } elseif ($payload.notificationType -is [string]) {
        $payload.notificationType
    } else {
        $null
    }
    $blockedTypes = @("approval_requested", "question_asked")
    $idleTypes = @("turn_completed", "turn_failed")
    if ($Action -eq "blocked" -and $blockedTypes -notcontains $notificationType) { exit 0 }
    if ($Action -eq "idle" -and $idleTypes -notcontains $notificationType) { exit 0 }
}

$sessionId = if ($null -ne $payload -and $payload.session_id -is [string] -and -not [string]::IsNullOrWhiteSpace($payload.session_id)) {
    $payload.session_id
} else {
    $null
}
if ($Action -eq "session" -and $null -eq $sessionId) { exit 0 }

$seq = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$herdr = if ([string]::IsNullOrWhiteSpace($env:HERDR_BIN_PATH)) { "herdr" } else { $env:HERDR_BIN_PATH }

try {
    if ($Action -eq "session") {
        $herdrArgs = @(
            "pane", "report-agent-session", $env:HERDR_PANE_ID,
            "--source", "herdr:vibe",
            "--agent", "vibe",
            "--agent-session-id", $sessionId,
            "--seq", "$seq"
        )
        if ($payload.source -is [string] -and -not [string]::IsNullOrWhiteSpace($payload.source)) {
            $herdrArgs += @("--session-start-source", "$($payload.source)")
        }
        & $herdr @herdrArgs 2>$null | Out-Null
    } else {
        $herdrArgs = @(
            "pane", "report-agent", $env:HERDR_PANE_ID,
            "--source", "herdr:vibe",
            "--agent", "vibe",
            "--state", $Action,
            "--seq", "$seq"
        )
        if ($null -ne $sessionId) {
            $herdrArgs += @("--agent-session-id", $sessionId)
        }
        & $herdr @herdrArgs 2>$null | Out-Null
    }
} catch {
}
