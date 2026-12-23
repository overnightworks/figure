# figure

## Commands

- `pnpm run` lists the package scripts. figure has no other task runner.
- `pnpm install --frozen-lockfile`: installs the dependencies; every command below needs it.
- `pnpm run check`: the type check of the sources and the tests.
- `pnpm run build`: emits `dist/`; the process-driven tests in `src/bin.test.ts` run it, so build first.
- `pnpm exec vitest run <file>`: one Node test file (a `*.browser.test.ts` file runs only through `scripts/run_browser_tests.sh`).
- `scripts/check_packed_tarball.sh <tarball>`: installs a packed tarball into a temporary directory and runs `figure check [--as clip|room]` from it; CI and the release build both call it.
- `node scripts/measure_bundle_size.mjs <tarball>`: prints the gzip size of a consumer bundle that only checks and of one that also shows a figure through the look step, built from a packed tarball.
- `node scripts/measure_budget_figure.mjs`: after `pnpm run build`, measures a synthetic figure, a clip and a room at the profiles' budgets in headless Chromium; it runs itself through `probe-run`, so run it directly, beside no other browser proof.
- `scripts/run_consumer_check.sh`: builds the package and the packed consumer, then runs the browser layer (`pnpm run test:consumer`) through `probe-run`.
- `scripts/run_browser_tests.sh <file>`: the named vitest files, whose browser project runs headless Chromium, through `probe-run` with one worker. Needs `pnpm exec playwright install chromium` once; never in watch or UI mode.
- `pnpm run stage`: builds and serves the demo stage on 127.0.0.1:4173 under the script policy, where a figure mounts at 390 and 1280 px.
- Release: dispatch `.github/workflows/release.yml` with the version equal to `package.json`'s, once the commit's review and CI are green (quality's `docs/release.md`).
- `quality check`: the shared static check. Run it at the release `.github/workflows/ci.yml` pins, after `git add` (it reads the index).

## Rules

- `src/check.ts`, `src/clipRules.ts`, `src/clipKeyRules.ts`, `src/roomRules.ts`, `src/sceneRules.ts` and `src/framingCamera.ts` import no module but the pure ones beside them, no Node one, three or @pixiv package: a browser and Node both run them. No module reachable from `index.ts`, `codes.ts` or `profile.ts` imports three; only `draw.ts` and what it imports do. `src/lookStep.ts` imports only pure modules beside it and touches no DOM and no network: the Node project runs it. `draw.ts` is no export of the package: `figureLook.ts` alone reaches it, by `import()`, and is the only module that calls `fetch`.
- A figure signal is a key of `figureSignal` in `src/signals.ts` and nowhere else. `mount` never rejects; a browser-only branch is driven in the browser project, never by a mock of WebGL.
- A look's ending is a member of `LookEnd` in `src/lookOptions.ts`: figure's signals but `drawn`, and what the step adds. `show` never throws and reports nothing before it returns; the browser project drives a figure look with `mount` real and `fetch` scripted.
- A gesture name is a key of `figureGesture` in `src/gestures.ts`, a framing name one of `figureFraming` in `src/framings.ts`, each nowhere else; both import nothing.
- A refusal code is a key of `refusalDescriptions` in `src/codes.ts` and nowhere else; a new rule adds its key there.
- A sound's mouth goal is a row of the table in `src/soundMouth.ts`, nowhere else.
- `src/cli.ts` is the only module that reads a file or prints; `src/bin.ts` only wires the process to it.
- Test files sit beside the module they test (`quality`'s test-layout rule); the builders in `tests/glbBuilder.ts`, `tests/clipBuilder.ts` and `tests/roomBuilder.ts` write bytes and never call the check.
- No third-party model bytes enter the tree; fixtures come from the builder.
- `package.json`'s `version` is the one version source; nothing is published to npm.

## Documents

- `README.md`: read when you build figure or run `figure check`.
- `docs/VISION.md`: read when you need to know what figure is for and what it is not.
- `docs/ARCHITECTURE.md`: read when you change the parts, the trust boundary or the package.
