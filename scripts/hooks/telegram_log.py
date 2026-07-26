"""Shared debug-log writer for the telegram progress hooks.

WHY THIS EXISTS AS ONE FILE, not four copies (card ea6d57d8, measured 2026-07-26):
of 1026 lines in debug.log, 18 carried a timestamp -- 1.7%. The `%Z` fix (448114b)
landed on the watchdog alone, because each of the four writers had its own copy of
`log()`. Four copies drift apart; the next fix would have had to be made four times
and would have been made once.

FORMAT: `YYYY-MM-DD HH:MM:SS TZ [writer] message`

  - DATE, not just time. Without it a log spanning midnight cannot be ordered: a
    "07:53 then 19:36" pair reads as a phantom gap exactly the way the missing zone
    did. This log gets compared against Telegram channel timestamps (UTC, `Z`
    postfix) -- date and zone are what make that comparison possible at all.
  - The stamp goes FIRST on the line. A reader who pipes this through `head -c` or
    reads a truncated tail keeps the part that says WHEN; a trailing stamp is the
    first thing lost.
  - `%Z` resolves to the local zone name (CEST/CET). Not decoration: without it a
    reader sees a 2h gap against UTC channel timestamps and reports a phantom
    finding -- or writes off a real one.

The writers keep their own `[submit]` / `[enforce]` tags inside the message, so the
`writer` argument names the PROCESS (submit, clear, watchdog, fallback) and the tag
names the code path. Both are useful; neither replaces the other.

Failure is silent BY DESIGN: a debug log that raises would take down the hook it is
instrumenting. Every caller also wraps the import in try/except, so a missing copy of
this file degrades to no logging rather than to a broken channel.
"""

import os
import time


def stamp(writer):
    """`YYYY-MM-DD HH:MM:SS TZ [writer]` -- the line prefix, without the message."""
    return f"{time.strftime('%Y-%m-%d %H:%M:%S %Z')} [{writer}]"


def write(progress_dir, writer, msg):
    """Append one stamped line to <progress_dir>/debug.log. Never raises."""
    try:
        os.makedirs(progress_dir, exist_ok=True)
        with open(os.path.join(progress_dir, "debug.log"), "a", encoding="utf-8") as f:
            f.write(f"{stamp(writer)} {msg}\n")
    except Exception:
        pass
