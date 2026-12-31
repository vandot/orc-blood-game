# orc-blood-game: for agents

This is an **ORC BLOOD** game written in pure **Blood 0.0.26** (`caps: []`, single-player 3D). Game code emits a portable drawing command stream and WGSL shaders and is not tied to the browser; today `orc` ships with a built-in WebGPU browser runner (`orc open`, `orc publish`) and headless software rendering (`orc see`), while a native desktop or other host is meant to read the same `engine/cli/CONTRACT.md` stream without changing game code (no native runner ships in `orc` yet).

Start in `game/game.blood` with `impl kit.Game for Play`, read `engine/kit/README.md`, and leave `game/web.blood` untouched.

Read one file at a time. Many agents' tools show only the beginning of a long output, and several files in one `cat` are soon too long. Every guide in `engine/docs/` and `engine/kit/README.md` fits by itself; read a file above 30 KB, such as `engine/plain/shader.blood`, in parts (`wc -c` shows the size).

## Commands

Run everything through `orc` — never invoke `blood` directly in parallel (two Blood runs in one folder cancel each other, `blood` is not on `PATH`, and `orc` sets the wasm32 workarounds).

```sh
orc doctor [--install]                   # check or install Blood 0.0.26, clang, wasm-ld, browser
orc check [--quick | --tests] [--json]   # full check, --quick (types and rules, in seconds) or --tests (those and the unit tests, for tuning)
orc see [play] [--strip 12] [--at 7.6s]  # shot, strip, or --film, from that time on -> .orc/see/; --no-words, --json
orc see --from 0,20,30 --to 0,0,0        # free camera shot (never changes game numbers)
orc see win --at 3s --at 16s --from eyes --from 26,16,22 --to 0,1,-6   # several moments and cameras: ONE run, one browser start; review a scene like this
orc see win --film --for 5s --level low  # a film; says how long it takes, and what is there stays playable when it is ended early
orc play win [--watch ship.x,sound.pass] # run plays/win.play, check expects, watch numbers and how often a sound began
orc play --auto [--write FILE] [--json]  # drive the game via auto(); optionally record a play
orc make NAME [--draft]                  # models/NAME.blood, a shape as formulas -> assets/NAME.glb, and orc model on it; never on a stranger's game; engine/docs/models.md
orc move NAME --onto FILE.glb            # models/NAME.blood onto an existing FILE.glb, rigged or still -> assets/NAME.glb, never overwrites FILE.glb; never on a stranger's game
orc model FILE.glb [--json]              # is this model or figure fit: its measures, clips, joints; a sheet from eight sides and one of its clips -> .orc/see/
orc speed win --at 5s --at 40s           # real graphics card speed and processor share (ask the person first; never on a stranger's game)
orc sound [hit] [--json]                 # measure the game's sounds; with a name also .png and .wav in .orc/sound/
orc open [--no-browser]                  # for a person: play it in one's own browser, Ctrl+C ends it
orc publish [--one-file]                 # the finished game: publish/ for a web host, or all of it in one publish.html that opens by a double click
orc upgrade [--yes]                      # bring a newer engine into this game: shows first what changes and what you have to change; --yes does it, checks, and goes back if that fails
orc blood guide list                     # list Blood's built-in guide topics (std, language, traps, ...)
orc blood map --sig 'kit.*'              # list signatures in a package or module; until the tools are there, read engine/kit itself
orc blood show NAME                      # inspect a symbol's docs, signature, or callers
```

- Every `orc` command prints short text by default or `--json`. Exit codes: `0` pass, `1` fail, `2` not counted (bad flags, missing tool, or play with no `expect`).
- `orc check` always ends by listing what it did **not** check. Tell the person that too, above all when the game's unit tests could not run because this computer has no clang. Never report "done" without looking at a picture (`orc see`) and running a play (`orc play`).
- End your answer to a person with how to play, as its last line: `orc open` and this folder's full path, with `orc` called the way you call it yourself. Never put that path into a file of the game. Say above it what to do with that line, for not everybody has used a terminal: open one, paste the line, press Enter; the game opens in the browser, and Ctrl+C ends it. If the game looks with the mouse (`.mouse(.Look)`), add: click the picture first, that click takes the mouse, and Escape gives it back. The first click also begins the game when the action is called `begin` and has `Mouse0` among its keys; with any other name it only takes the mouse.
- Whoever doesn't want a terminal gets a page: `orc publish --one-file` makes `publish.html`, which opens by a double click in Chrome and can be sent to a friend. Offer it, or make it at once if they seem new to this.
- Keep passing plays in `plays/*.play`: `orc check` re-runs kept plays so earlier behavior cannot regress silently.
- In a unit test (`game/*_tests.blood`) compare two values: `assert reached >= 5` shows both when it fails, a plain condition such as `assert all_reached` shows none. Write one test for each case instead of a loop over them, or the answer doesn't say which one failed.

`orc help COMMAND` says more about each; `orc help play` is all there is to know about writing a play:

```
# plays/win.play
wait 1s
until state = won within 60s hold thrust
expect score >= 3
see won                                  # optional render checkpoint during orc check (also: see at 10s mid)
```

## Make the starter your own

The folder began as a whole game: code, models, plays that passed. If yours is another game:

1. Let go of its plays before you change the rules: `orc play --forget plays/*.play`, then delete those files. `plays/kept.json` is orc's own list of the plays that passed; never write into it. A play that is gone but still on that list makes `orc check` fail.
2. Keep `game/web.blood` and `game/package.blood`. Read the other files in `game/`, then write yours in their place, a few at a time, so that `orc check --quick` stays green.
3. Delete what your game doesn't load from `assets/`, and its line under "What it began from" in `CREDITS.md`. What you keep keeps its line.
4. Make your own `win.play` and `lose.play` as soon as the game can be won and lost. Nobody writes a win by hand in a game that is steered: write `auto()` in `game.blood`, a simple player that wins, and let `orc play --auto --write plays/win.play` record it. Put your `expect` lines at its end, and a `wait 3s` behind them if the end picture comes later.

## Looks

Plain shapes are for finding out whether the game plays well. Before anybody else sees it, read `engine/docs/looks.md` and work by it:

1. The three to five things one looks at most become models with baked surfaces. If `orc doctor` finds clang, `orc make` makes all of them: read `engine/docs/models.md`. If not, `engine/art/sculpt.mjs` does, with Node only: `node engine/art/milestone.mjs`, then `orc model assets/milestone.glb` shows one.
   An opponent of stone or metal, an armoured guard, a machine, or an animal without fur (such as a viper) can be made as a single animated figure with `orc make` (`fn figure` in `engine/docs/models.md`), or as stiff moving parts without clang. Bare faces, skin, and fur come out as dolls: take an external `.glb` with a skeleton (and animate it with `orc move NAME --onto FILE.glb` if needed), or keep them covered, and say so.
2. Then the ground and where things meet it, light and air, signs and words.
3. Look at large pictures (`orc see win --at 2s --at 9s --size 1440x810`), name the three things that look most like a beginner's work, mend them, and look again until there are none.

## Folder layout

- `workspace.blood` — pinned Blood version and workspace members.
- `game/` — your game code (`package.blood`, `game.blood`, and `web.blood` — leave `web.blood` as generated). All `.blood` files in it begin with `namespace game` and see each other without any import.
- `engine/` — vendored engine packages (`engine/kit/README.md`) and `engine/docs/` copied by `orc new`, and `engine/art/`, which makes models. **Do not edit `engine/`.**
- `models/` — with clang: one `NAME.blood` for each model of `orc make`, a figure's movements in it. No part of the game. `orc make` runs them as a program: not in a game that you don't trust.
- `art/` — without clang: one `NAME.mjs` for each model, which writes `assets/NAME.glb` with `engine/art/sculpt.mjs`; also a safe place to keep downloaded source files for `orc move` separate from generated game assets (for example `art/source/Fox.glb` -> `assets/fox.glb`).
- `assets/` — files loaded by the game.
- `plays/` — deterministic `.play` scripts, and `kept.json`, orc's list of those that passed.
- `CREDITS.md` — who made the game, and whose each file in `assets/` is; `orc publish` asks for it.
- `CLAUDE.md`, `GEMINI.md` — only lead to this file.

## Non-obvious rules

1. **Blood is not Rust or TypeScript.** Read `engine/docs/blood.md` and use `orc blood guide|map|show` before guessing:
   - No `use`/`import`, no `::` (use `.`), no `let mut` (`let` is mutable), no `as` casts (use `.to_f32()`, `.to_u64()`), no `usize`, no `/* */`, no `if let` (use `is` or `let ... else`), no `dyn`.
   - Every `const` needs `: Type`. Repeat `mut` at call sites (dot receiver `mut` is automatic); `move` is optional at call sites and values passed to `push`/`insert` are moved anyway.
   - Methods are `Type.name(x: Type, ...)`; traits use `impl Trait for Type`; `self` is reserved.
   - Enum values need `.Variant` or `Enum.Variant`. Derive `Eq` for `==`, derive `Copy` to copy, never derive `Clone`.
   - Return type goes before `needs` and `fails`. No `std.sys.Stdio` in game code — report values in `numbers` and inspect with `orc play --watch`.
2. **Never read a clock.** `step` runs at fixed `1/60` s (`kit.STEP`). Seed all randomness with `kit.dice(seed, "name")`. `draw` starts with an empty `kit.Picture` and must not mutate game state.
3. **Wire state, numbers, and restart cleanly.** Return `.Menu`, `.Playing`, `.Won`, or `.Lost` from `fn state`. Emit finite numbers in the same order every step via `n.number`/`n.count`/`n.place`/`n.flag`/`n.word`. Make restart an action in `about()` so plays can test win, loss, and restart.
4. **Never position HUD in pixels.** Use `p.words.text(.TopLeft, ...)` / `.box` / `.bar` (hundredths of `min(width, height)`).
5. **Diagnose black frames first.** Run `orc see --json` for shader/GPU errors, missing files, camera pose, and draw count.
6. **Check conventions before placing meshes or lights.** Read `engine/docs/first-page.md` (+Y up, -Z ahead, metres, CCW, camera-relative, reverse-Z, linear light, `kit.camera` lens in degrees).
7. **Software rendering is for looks only.** Never take a time from `orc see`. `orc speed` loads this computer's real graphics card fully: ask the person before running it, and never run it on a stranger's game. On a Mac, it leaves out what was measured beside other programs' work.
8. **Avoid browser-owned modifier keys.** `ShiftLeft`/`ShiftRight` work directly, whereas `Control*`, `Alt*` and `Meta*` are ignored by default in the browser host (prefer `ShiftLeft`, `KeyC`, `KeyQ`, `KeyE`). Even with `.modifiers()`, never pair `Control*` with `KeyW`, `KeyT` or `KeyN` because `Ctrl+W` closes browser tabs.
