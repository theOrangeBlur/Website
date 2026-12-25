# Absolute 25 (red & blue Thermometers)

A two-color Thermometers logic puzzle, published on the site as **Absolute N**, where N is the board's cell count: the 5×5 daily is Absolute 25, and Free Play's name follows the chosen size (`gameName()` in `src/site.ts`). It was called Thermometers until 2026-11-04. Supabase tables, award/comment keys and localStorage keys still use `thermo_`, and the pieces in the rules are still thermometers. The old URL `Puzzles/Thermometers/play/thermometers.html` is a hand-written redirect stub.

The project is the puzzle plus a lab for generating, playing and grading puzzles. It's built with Vite + TypeScript, vanilla DOM and SVG, and tested with Vitest. Generation runs in a Web Worker. There's no framework and no runtime dependencies.

- `README.md`: rules, commands, file layout, how generation and difficulty work.
- `DESIGN.md`: the history. What the designer asked for, what the data showed, and why things are the way they are. **Read it before changing rules, difficulty, generation or hints.**

## Working with the designer
The user is the puzzle's designer. They playtest and decide by feel, then ask for changes. Several of their preferences are settled:

- **Rules are theirs to decide.** Don't change them without asking:
  - one color per thermometer
  - one clue per line: red, blue, black or blank
  - never a black 0
  - a unique solution
- **Difficulty is measured in logic jumps,** not in the highest tier used. A jump is any step beyond counting one line (tiers 3–5). Its *chain* is how many lines it holds at once.
  - The designer set the bands: Medium 1–2 jumps with chains ≤ 2; Hard ≤ 4 jumps with chains ≤ 4.
  - Report difficulty in these terms, with data (`npm run presets`, `npm run jumps`).
- **Board sizes are 4×4–10×10, with 6×6 the main target.** The designer first dropped boards above 8×8, then brought 9×9 and 10×10 back for Free Play (2026-11-03). The presets hit their bands there unchanged; the cost is generation time (see the README table).
- **The daily puzzle is 5×5 Medium.** The designer chose it and liked it.
- **Hints must explain *why*.** They name the lines, numbers and thermometers, say what would go wrong otherwise, and end with the cells settled. A hint that's true but only states a conclusion counts as a bug.
- When they share a screenshot of a confusing hint, walk through the logic on that board first, then fix the generator of the explanation.

## Things that are easy to break
- **Determinism.** Puzzles come from the seed through `rng.ts`. Any change to the generator, layout, solution sampling or presets changes the puzzle a given seed produces, and that includes every daily (`daily-YYYY-MM-DD`). Say so when a change does this.
- **Hint matching.** `game.ts` `nextStep()` compares the player's marks, turned into per-cell masks (1 empty, 2 red, 4 blue), with the solver's step masks. New marks or tools must feed `playerMasks()`.
- **Black 0.** The generator must never produce one. A test covers it.
- **Strict uniqueness in minimize** (`isUnique(..., hard)`) is what creates jumps. It's on when `minJumps > 0` or `minTier >= 4`. Turning it off makes Medium and Hard come out Easy.
- **The lab's Build tab** (`builder*.ts`, `core/draft.ts`, `core/analyze.ts`, `ui/library.ts`, ported from the standalone Thermometers project on 2026-11-28) is for hand-crafted puzzles, 4×4–8×8. It must keep enforcing black-0 and one clue per line. Its library lives in localStorage (`thermo.builder.*`), so changing the `Draft` shape needs a migration or old saves break. `board.ts` draws its editing overlay through `BoardView.editor`; play leaves that out.
- **Small boards** get extra attempts (3× at 4×4, 2× at 5×5) inside `generate()`. Thermometer length is capped at the board width.

## Checking work
- Run `npm run typecheck` and `npm test` after every change. Tests take about 10 s.
- For difficulty or generation changes, rerun `npm run presets -- 6 40`, plus 5×5 if the daily could be affected. Then compare with the tables in `README.md`, and update those tables if the numbers move.
- For hint text, use `npm run path -- medium <seed>` or `npm run path -- daily <date>` to read whole solve paths.
- For UI changes, run the app and look at it. The previous session drove it with playwright-core and the system Chrome. playwright-core isn't a dependency of this project, so install it somewhere temporary if you need it.

## On the website
- Two pages, both Vite entries:
  - `absolute.html` + `src/site.ts`: the public page, with Daily Challenge and Free Play.
  - `lab.html` + `src/lab.ts`: the designer's lab.
- **Deploy:** `.github/workflows/build-absolute.yml` builds on every push to `main` and commits `dist/` to `play/`. The site links to `Puzzles/Absolute/play/absolute.html`. Don't edit `play/` by hand. `base` is `'./'`.
- The public page loads the site-wide scripts (`/shared/auth.js`, `awards.js`, `comments.js`, ...) from the site root with `vite-ignore`. They live at the **repo root**, outside this project, so `vite.config.ts` has a dev-only `siteRoot()` middleware that serves them (and any other repo-root path this project doesn't have) during `npm run dev`. Preview with `npm run dev` and open `/absolute.html`; sign-in, awards and comments work there, and it talks to the live Supabase. `play/` only changes when CI builds after a push (or `npm run build`), so a static preview of `play/absolute.html` shows the last build, and a static preview of the source `absolute.html` can't run `src/site.ts`. On localhost, `window.__thermo()` returns the current `Game` for test scripts.
- **The daily:**
  - The day is the EST day key (`dayKey()` in `daily.ts`), the same as Final Wordle's. The seed is still `daily-YYYY-MM-DD`.
  - `.github/workflows/generate-daily-absolute.yml` runs `npm run publish-daily` each night. It stores today's and tomorrow's puzzles in Supabase `thermo_daily` and never overwrites a stored day, so **a generator change no longer changes published dailies**. The page generates locally only if a day is missing.
  - Scores go to `thermo_scores`. A hint adds 30 s, Check is free, and Reveal ends the run with no score. Schema: `/supabase/thermometers.sql`.
- Free Play keeps personal bests per size and difficulty in localStorage (clean solves only), and builds the next puzzle in the background.
- **Hand-made mode:** the designer's own puzzles live in `hand-made/thermo-library.json` (saved from the lab) and are bundled by `src/core/handmade.ts`, which sets the play order by seed (`HANDMADE_ORDER`). Puzzles not in that list go at the end. The mode is open to everyone and replaces the old guided tutorial, which is unwired from the page (`ui/tutorial.ts` and `core/tutorial-puzzle.ts` are kept for now; `?tutorial` opens Hand-made). The first `HANDMADE_INTRO` (4) levels are the introduction and teach the game without words. Levels 5+ and the bracketed "introduction" / "advanced" labels only appear once those are solved, with a reveal animation the first time. A pulsing "start here" sits on the Hand-made button (and a nudge on the Daily's BEGIN screen) until the player completes a daily (`hasCompletedDaily()`, plus the signed-in `perk:comment_thermo_daily`). Each solve opens the next puzzle, and a reveal doesn't count (`thermo_handmade_progress`). The mode has no Check, Hint or Reveal (buttons hidden, H key off) and shows no timer, times, sizes or difficulty labels (the designer disagrees with the automated grades). Each solve is sent to Supabase `thermo_handmade_times` (insert-only for players, read in the dashboard; schema in `/supabase/thermo-handmade.sql`). Tools arrive as needed (`handmadeTools()` in `handmade.ts`, by position): puzzles 1–2 get only red and ✕ (right-click marks ✕), puzzle 3 adds blue and both colored ✕, and puzzle 4 adds Either and Mark thermo. `Game.tools` / `allowWhole` block the shortcuts for locked tools too. A test checks every puzzle is unique, solvable by logic and free of black 0s.
- **Hand-made reward:** solving every hand-made puzzle grants the `thermo_handmade_all` award ("Handcrafted", checked in `finishHandmade()` and once at startup), which carries the `skin:thermo_colors` reward (`supabase/awards.sql`, `unlocks.sql`). Accounts holding it get a 🎨 Colors button (`src/ui/colors.ts`) to swap red and blue for any two colors (saved in localStorage `thermo_colors`). The page then calls them "hot" / "cold", drawn in those colors, in tools, rules and every `message()`. Solver text still says red/blue, and the swap happens only on display. Every red/blue shade on the public page must come from the `--red`, `--blue`, `--red-text`, `--blue-text`, `--red-tint` and `--blue-tint` variables in `site.css` (`.board-wrap #board` inherits `--red`/`--blue` from the page), or custom colors will miss it. The lab keeps red and blue.
- **Christmas colors:** on `HOLIDAY_KEY` (2026-12-25, EST day) `applyColors()` makes the public page red and green for everyone, words included, and it goes back the next day. Players with their own custom colors keep them. Puzzles, clues and solver text are unchanged.
- **Editing hand-made puzzles:** the lab preloads `hand-made/thermo-library.json` into the Build tab's library (`seedLibrary()`, once per seed, keeping the `custom-<id>` seeds so they match the public page). To change the public set, edit in the lab, press **Export library**, and replace `hand-made/thermo-library.json` with the download. A new puzzle goes at the end of the public order unless it's added to `HANDMADE_ORDER`.
- Keep `worker: { format: 'es' }`. The generator worker is an ES module.
- Saved settings and the playlog live in localStorage per origin, so the lab on the website starts fresh. The designer can export the playlog from the Playlog tab.
