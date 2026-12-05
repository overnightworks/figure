# figure

The fleet's VRM 1.0 profile as a check: the framework-free TypeScript ESM package `overnightworks-figure`.

figure ships three things. The check, `figure check <file>...` and `checkFigure(bytes)`, tells whether figure files meet the
profile's container, VRM and budget rules; its siblings judge a gesture clip (`--as clip`, `checkClip`) and a persona's room,
one static GLB of unlit materials (`--as room`, `checkRoom`). The drawing, `mount` from `overnightworks-figure/draw`, draws a
figure that passes into an app's canvas and lets the app drive it: idle motion, thinking, listening, waving and speaking, and the agent's own room behind it.
`overnightworks-figure/vocabulary.json` lists the gesture, framing and mood names for a consumer that does not run TypeScript.
Why figure exists and what it is not: [docs/VISION.md](docs/VISION.md). Its parts: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Needs Node 24 or 26 and pnpm (the versions `package.json` pins).

```sh
pnpm install --frozen-lockfile
pnpm run build
node dist/bin.js check path/to/figure.vrm
node dist/bin.js check --as clip path/to/gesture.vrma
node dist/bin.js check --as room path/to/room.glb
```

`mount` runs the check itself before three parses a byte. An app that wants the verdict earlier, before it keeps a file, calls `checkFigure(bytes)` from the package root, which returns the list of refusals for a file's bytes;
it runs in a browser and in Node. `checkClip(bytes)` and `checkRoom(bytes)` do the same for a clip and a room.

## Mount a figure

An app that shows a figure hands `mount` a canvas and the file's bytes. It shows its own symbol until the figure says
`drawn`, and again for every signal that ends the figure:

```ts
import { checkFigure } from 'overnightworks-figure';
import { mount, type FigureHandle, type FigureSignal } from 'overnightworks-figure/draw';

export async function showFigure(canvas: HTMLCanvasElement, figureUrl: string, showSymbol: (shown: boolean) => void): Promise<FigureHandle> {
	showSymbol(true);
	const bytes = new Uint8Array(await (await fetch(figureUrl)).arrayBuffer());
	// Optional: `mount` runs the same check and answers `refused`; calling it first names the rules a file breaks.
	console.log(checkFigure(bytes).map((refusal) => refusal.code));
	return mount(canvas, bytes, { onSignal: (signal: FigureSignal) => showSymbol(signal !== 'drawn') });
}
```

`mount` never rejects, and the first signal has reached `onSignal` before it resolves. The app reports facts through the
returned `FigureHandle` (`think`, `listen`, `speak`, `gesture`, `frame`, `gestures`, `room`, `dispose`) and the figure decides its motion.
`speak({ voice, sounds })` takes the sounds the speech service timed, and the lips then follow them. Each method's behaviour,
including its edge cases, is the doc comment of `FigureHandle` in `src/mountOptions.ts`; the options are the doc comments of
`MountOptions` there, and both ship in the package's types. The names the options and methods take are the keys of
`figureGesture` and `figureFraming` (exported from the package root) and the moods of `FigureMood` (from `overnightworks-figure/draw`).

| Signal | Means | The app |
|---|---|---|
| `drawn` | the first frame is on the canvas | hides its symbol |
| `unsupported` | the canvas gives no WebGL 2 context | shows its symbol |
| `refused` | the check refused the bytes, or loading or drawing failed | shows its symbol |
| `lost` | the canvas's WebGL context was lost, while the figure loaded or after it was drawn | shows its symbol |
| `slow` | the figure's frames are too slow for this device (`src/frameTimeGuard.ts`) | shows its symbol |

`unsupported`, `refused`, `lost` and `slow` end the figure for good: nothing is drawn after them and the package does
not restore. An app that wants the figure again mounts it on a fresh canvas, because a canvas whose context was lost or
freed cannot give another.

**The app owns** the canvas and its CSS size, the fetch of the bytes, its symbol and `dispose`. **The package does** the
rest, never writes the canvas's `style` and adds no element to the page.

The page may run under a strict script policy (no inline script, no `eval`, no network beyond its own origin); under it
the app sizes its canvas through `canvas.style` from script, and `img-src` needs `blob:`. The exact policy the package is
tested under and why it holds are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Install

A consumer pins a release's tarball by URL. Every release is on the repository's
[releases page](https://github.com/overnightworks/figure/releases), immutable, and holds one tarball:

```
https://github.com/overnightworks/figure/releases/download/v<version>/overnightworks-figure-<version>.tgz
```

```sh
pnpm add https://github.com/overnightworks/figure/releases/download/v0.11.0/overnightworks-figure-0.11.0.tgz
```

pnpm records the tarball's `sha512-` integrity in `pnpm-lock.yaml`, and npm takes the same URL; the value to compare stands at the top of the release's
notes, below it the gzip size of a bundle that only checks and of one that also mounts.

The package brings `three`, `@pixiv/three-vrm` and `@pixiv/three-vrm-animation` as dependencies. Only
`overnightworks-figure/draw` imports them: a consumer that only checks (the package root, `overnightworks-figure/codes`,
`overnightworks-figure/profile` or the command) loads nothing of three.

`overnightworks-figure/vocabulary.json` is `{"version": 1, "gestures": [...], "framings": [...], "moods": [...]}`, written by the
build from `figureGesture`, `figureFraming` and `figureMood`. `version` rises only on a breaking change and a new key is
additive, so read the keys you know. Import it with
`import vocabulary from 'overnightworks-figure/vocabulary.json' with { type: 'json' }`.

## Exit codes

| Exit | Meaning | Output |
|---|---|---|
| 0 | every file passes every rule | one line per file on stdout |
| 1 | at least one file is refused and every file was read | one line per refusal on stdout, starting with its code (prefixed with `<file>: ` when several files are given) |
| 2 | no verdict: no file named, an unreadable file, an unknown command, a misplaced or unknown `--as` | the reason, or `usage: figure check [--as clip\|room] <file>...`, on stderr |

`--as` sits between `check` and the file and its value is `clip` or `room`; without it the file is a figure. The codes and
the exit codes are the contract; the wording of a line is not.

## Refusal codes and profiles

The closed set of refusal codes, each with its description, is `refusalDescriptions` in `src/codes.ts`, exported as
`overnightworks-figure/codes`; a refusal may carry a text naming what it found, which the command prints after the code. The
profile's values are `figureProfile`, `clipProfile` and `roomProfile` in `src/profile.ts`, exported as
`overnightworks-figure/profile`; the budgets stand on a measurement in headless Chromium (`scripts/measure_budget_figure.mjs`).

- A clip is a `.vrma` file: `VRMC_vrm_animation` 1.0 with the required humanoid, at least one animation and no mesh or image.
  A track for a bone a gesture does not own passes the check and is dropped when a clip plays.
- A room is one static GLB of meshes under nodes with unlit materials, because the room carries its own light.
- A room follows a convention the check does not judge: metres, +Y up, the floor at y = 0, the figure at the origin facing
  +Z, and the side toward the camera open or back-face culled. A room that breaks it shows wrongly and corrupts nothing.
  The camera sees 20 m at most.
- A room is drawn behind the figure in every framing, after `drawn`: `mount` does not wait for it. `room(bytes)` replaces it
  during a call, `room(null)` removes it, and a room that is refused or fails to load gives no signal. A room is static.

## Develop

`pnpm run check` type-checks, `pnpm exec vitest run <file>` runs one test file (build first), and `quality check` runs the
shared static check. `pnpm run stage` serves a demo page on localhost, where a figure mounts at 390 and 1280 px, waves on
a button, plays a clip picked from a file for the wave and shows a room, a synthetic one or one picked from a file. [AGENTS.md](AGENTS.md) lists the commands and rules for agents.
