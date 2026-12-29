---
name: diagnose
description: Find out why something in yena failed - a command, a module, a chat, a device or a run in the background - from yena's own log, with the log console command. Use when the user says something does not work, when a command fails for a reason its error does not tell, or before changing the code of yena or a module to fix a fault.
commands: log
---

# Finding the cause in yena's log

Run these as console lines (console tool `mcp__yena__run_command`). Secrets are masked in the log already.

1. `log problems --since 2h` lists warnings and errors, the same ones counted together. `--module <name>` narrows it.
2. Each has an id after `#`. `log show --trace <id>` gives everything that one action did, in every module, in order.
   Records marked `kept` are details that are written only because the action failed.
3. No id, or nothing there: `log show --module <name> --since 30m`, or `--find <text>` with a word of the error.
4. Still unclear and it can be repeated: `log level debug` (the user is asked), repeat it, look again, then put the level
   back with `log level info`.

## Reading it
- Start from the first problem of a trace; the later ones are usually its consequences.
- `still running` without `ok` or `failed` after it: the command hangs, the last record before it says where.
- `rolling back`: a module's new version did not load and the one before runs again.

Tell the user the cause in a sentence and what to do. Quote a log line only when it helps. A fault with no record is a
fault too: say which place logs nothing.
