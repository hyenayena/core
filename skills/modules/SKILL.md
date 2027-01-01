---
name: modules
description: Add, update, remove or reload yena's modules with the mod console command, write a new module or tool from the template, and change an installed one so that updates keep the change. Use when the user wants a new ability or tool in yena, something about a module done differently, or a newer version, or asks what is installed.
commands: mod
---

# Modules of yena

Everything here applies to the running service at once; nothing has to be built or restarted by hand. Console tool:
`mcp__yena__run_command`. Changing modules asks the user.

- `mod list`: what is installed and what yena offers besides.
- `mod install <name>…`: official modules by name, `owner/repo` from GitHub, `./folder` for one made here. Without a
  name: the set yena offers for a start.
- `mod update [name…]`, `mod remove <name>…`.
- `mod reload <name>`: after its files changed. A chat of that module, yours too, comes back by itself and gets a note of what was loaded; your turn is cut off there, so save what you need first and say it before reloading the module
  this chat runs on.

## What to expect
- A version that does not load goes back to the one before by itself, and the error says why. More: `log problems`.
- `core`, and what core uses, end with a short restart of the service. The new version is tried apart first, and if the
  service then does not run with it, the one before comes back at the next start by itself: look at `mod list` after it.
- `restart` starts the service again (the user is asked); your chat comes back by itself. Only `mode` and, in dev mode,
  changes of yenapi itself or of `core` need it.
- npm packages come from the module's `package.json`, Python libraries from `"python": ["name==1.2.3"]` in its
  `yena.json`. Never install them by hand into the module's folder.
- Install only what the user asked for: a module runs with yena's own rights.

## Write a new one
When no module does what the user wants (look at `mod list` first), write one in an isolated project:
1. `mod new <name> <full path of a new folder> --about <what it does, in one sentence>`. It is a small working module.
2. Replace the notes example: the command in `src/commands.ts`, the work in files of its own beside it, tests in `tests/`,
   the skill in `skills/<name>/SKILL.md`. Other modules only through `src/deps/`, and only what the job needs.
   What only reads gets `agent: 'safe'`, everything else `'confirm'`. If a script can do the work, it calls no model.
3. `mod check <folder>` until it is in order, then `mod test <folder>`.
4. `mod install <folder>`: the user decides. After a later change, raise the version and install the folder again.

## Change an installed one
Never edit an installed module: an update replaces it. The user's changes lie outside it:
1. `mod changes start <module> <full path of a new folder>`; add `src/<file>.ts` only if a file has to be replaced.
2. Prefer `extend.ts`, which adds to the commands or wraps them, and `skills/`. A replaced file can clash with updates.
3. `mod changes apply <module> <folder>`; the user is asked. If they do not load, those before stay.

To improve the module itself for everyone: clone its repository into a folder in `/tmp`, change it there with its tests,
raise the version, `mod check` and `mod test` the folder, then `mod install <folder>`. Once it is pushed,
`mod install <name>` takes it from its repository again. `mod update` skips a module whose folder is gone and says so.

`mod changes list` says what is in effect. After a clash, `mod changes start` gives a folder with both versions marked.
