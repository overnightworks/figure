# figure

The fleet's VRM 1.0 profile as a check: the framework-free TypeScript ESM package `overnightworks-figure`.

figure ships three things. The check, `figure check <file>` and `checkFigure(bytes)`, tells whether a figure file meets the
profile's container, VRM and budget rules; its siblings judge a gesture clip (`--as clip`, `checkClip`) and a persona's room,
one static GLB of unlit materials (`--as room`, `checkRoom`). The look step, `show` from `overnightworks-figure/look`, takes an
agent's looks as paths the app serves, fetches and draws the first that works and falls back to the next; the app drives a drawn
figure, which moves idly, thinks, listens, waves and speaks, with the agent's own room behind it.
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

The look step runs the check itself before three parses a byte. An app that wants the verdict earlier, before it keeps a file, calls `checkFigure(bytes)` from the package root, which returns the list of refusals for a file's bytes;
it runs in a browser and in Node. `checkClip(bytes)` and `checkRoom(bytes)` do the same for a clip and a room.

## Show an agent's look

An app that shows an agent hands `show` a host element that holds nothing else and the agent's looks in the agent's order, each resolved to a path the app itself serves. It shows its own symbol until the step reports `shown`, and again after every `ended`:

```ts
import { preload, show, type LookHandle } from 'overnightworks-figure/look';

// When the page that will show agents starts: loads the drawing code ahead of the first figure.
preload('figure');

export function showAgent(host: HTMLElement, figurePath: string, showSymbol: (shown: boolean) => void): LookHandle {
	showSymbol(true);
	return show(host, [{ kind: 'figure', path: figurePath }], { onReport: (report) => showSymbol(report.state !== 'shown') });
}
```

`show` returns at once and never throws. The app reports facts through the returned `LookHandle` (`think`, `listen`, `speak`, `gesture`, `frame`, `dispose`): the step keeps the last `think`, `listen`, `speak` and `frame`, a look that shows starts in them, and a `gesture` reaches only a look that is shown. The first framing is a `frame` call right after `show`.

| Report | Means | The app |
|---|---|---|
| `shown` | the look's first picture is on its element | hides its symbol |
| `ended` | that look is over for good, for its `reason`, a `LookEnd` | shows its symbol; the next look is tried |
| `none` | no look is shown and none is left | keeps its symbol |

| `reason` | Means |
|---|---|
| `unsupported` | the canvas gives no WebGL 2 context |
| `refused` | the check refused the file, or loading or drawing failed; `checkFigure(bytes)` names the rules a refused file breaks |
| `lost` | the canvas's WebGL context was lost, while the figure loaded or after it was drawn |
| `slow` | the figure's frames are too slow for this device (`src/frameTimeGuard.ts`) |
| `unloaded` | the figure file or the drawing code did not come |

An ended look is not tried again: an app that wants the figure back calls `show` again, after `none` or `dispose`.

`speak({ voice, sounds })` takes the agent's voice as an audio node and the sounds the speech service timed, and the lips then
follow them. Each method's behaviour, its edge cases included, is the doc comment of `FigureHandle` in `src/mountOptions.ts`,
which ships in the package's types. The names `gesture` and `frame` take are the keys of `figureGesture` and `figureFraming`
(exported from the package root), and the moods are those of `FigureMood` (from `overnightworks-figure/look`).

**The app owns** the host, the size of `host > canvas`, the paths, its symbol and `dispose`. **The package** fetches the figure, its clips and its room from those paths, adds one `<canvas>` to the host per figure look and removes it when the look ends, and writes no class or style. Without `preload`, the drawing code loads when the first figure look is tried. Each type's doc comment in `src/lookOptions.ts` ships with the package.

The step adds the canvas, so the app sizes it by a rule in a stylesheet its page's policy allows. A canvas with no CSS size grows with every frame on a screen with more than one device pixel per CSS pixel.

The page may run under a strict script policy (no inline script, no `eval`, no network beyond its own origin); `img-src` then
needs `blob:`. The script policy the package is tested under allows no stylesheet file and no `<style>`; under it the canvas's
rule goes into a constructed sheet in `document.adoptedStyleSheets`. The exact tested policy and why it holds are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Install

A consumer pins a release's tarball by URL. Every release is on the repository's
[releases page](https://github.com/overnightworks/figure/releases), immutable, and holds one tarball:

```
https://github.com/overnightworks/figure/releases/download/v<version>/overnightworks-figure-<version>.tgz
```

```sh
pnpm add https://github.com/overnightworks/figure/releases/download/v0.13.0/overnightworks-figure-0.13.0.tgz
```

pnpm records the tarball's `sha512-` integrity in `pnpm-lock.yaml`, and npm takes the same URL; the value to compare stands at the top of the release's
notes, below it the gzip size of a bundle that only checks and of one that also shows a figure.

The package brings `three`, `@pixiv/three-vrm` and `@pixiv/three-vrm-animation` as dependencies. Only the code that draws a
figure imports them, and `overnightworks-figure/look` loads it when its first figure look is tried or the app calls `preload('figure')`: a consumer that only checks (the package root, `overnightworks-figure/codes`,
`overnightworks-figure/profile` or the command) loads nothing of three.

`overnightworks-figure/vocabulary.json` is `{"version": 1, "gestures": [...], "framings": [...], "moods": [...]}`, written by the
build from `figureGesture`, `figureFraming` and `figureMood`. `version` rises only on a breaking change and a new key is
additive, so read the keys you know. Import it with
`import vocabulary from 'overnightworks-figure/vocabulary.json' with { type: 'json' }`.

## Exit codes

| Exit | Meaning | Output |
|---|---|---|
| 0 | the file passes every rule | one line on stdout |
| 1 | the file is refused | one line per refusal on stdout, starting with its code |
| 2 | no verdict: no file named, a file that cannot be read, an unknown command, an `--as` that is neither `clip` nor `room` | the reason, or the usage line `usage: figure check [--as clip\|room] <file>`, on stderr |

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
- A room is drawn behind the figure in every framing. The figure does not wait for it, and a room that is refused or fails to
  load shows none. A room is static.

## Develop

`pnpm run check` type-checks, `pnpm exec vitest run <file>` runs one test file (build first), and `quality check` runs the
shared static check. `pnpm run stage` serves a demo page on localhost, where a figure mounts at 390 and 1280 px, waves on
a button, plays a clip picked from a file for the wave and shows a room, a synthetic one or one picked from a file. [AGENTS.md](AGENTS.md) lists the commands and rules for agents.
