# figure

The fleet's VRM 1.0 profile as a check: the framework-free TypeScript ESM package `overnightworks-figure`.

The check, `figure check <file>` and `checkFigure(bytes)`, tells whether a figure file meets the profile's container, VRM and budget rules; its siblings judge a gesture clip (`--as clip`, `checkClip`) and a persona's room (`--as room`, `checkRoom`). The look step, `show` from `overnightworks-figure/look`, takes an agent's looks, figures or live videos, as paths the app serves, shows the first that works and falls back to the next; the drawn figure moves idly, thinks, listens, waves and speaks, with the agent's room behind it.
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

The look step runs the check itself before three parses a byte. For a verdict before keeping a file, an app calls `checkFigure(bytes)`, `checkClip(bytes)` or `checkRoom(bytes)` from the package root, in browser or Node; each returns the refusals.

## Show an agent's look

An app hands `show` a host element that holds nothing else and the agent's looks in the agent's order, each resolved to a path the app serves. It shows its own symbol while no look is shown:

```ts
import { preload, show, type Look, type LookHandle } from 'overnightworks-figure/look';

// When the page that will show agents starts: loads the drawing code ahead of the first figure.
preload('figure');

export function showAgent(host: HTMLElement, looks: readonly Look[], showSymbol: (shown: boolean) => void): LookHandle {
	showSymbol(true);
	return show(host, looks, {
		onReport: (report) => {
			if (report.state !== 'ended' || report.wasShown) showSymbol(report.state !== 'shown');
		}
	});
}
```

`show` returns at once and never throws. The app reports facts through the returned `LookHandle` (`think`, `listen`, `speak`, `gesture`, `frame`, `mute`, `order`, `dispose`): the step keeps the last `think`, `listen`, `speak`, `frame` and `mute`, a look that shows starts in them, and a `gesture` reaches only a shown look. Set the first framing by calling `frame` right after `show`.

A look is `{ kind: 'figure', path }` or `{ kind: 'video', path, iceServers }`, a video's `path` being the app's route (video's [`docs/wire.md`](https://github.com/overnightworks/video/blob/main/docs/wire.md)). The object is the look, and an equal new one loads anew: make one only for a new session or to retry a look that ended for good. `order(looks)` replaces the list; `mute(true)` silences a video. With nothing shown, the first figure behind a loading video look may show meanwhile, with its own `shown`. A look the step stops, replaced or left out by a new order, gets no report of its own: the next look's `shown` or `none` tells it. `dispose` sends no report: the app shows its symbol itself.

| Report | Means | The app |
|---|---|---|
| `shown` | the look's first picture is on its element | hides its symbol; plays the voice itself unless `carriesVoice` |
| `ended` | that look is over, for its `reason`, a `LookEnd`; for good unless the reason is `slow` | with `wasShown`, shows its symbol and plays the voice; the next look is tried |
| `none` | no look is shown and none is left to try, a figure that was too slow not counted | shows its symbol, plays the voice |

| `reason` | Means |
|---|---|
| `unsupported` | the canvas gives no WebGL 2 context |
| `refused` | the check refused the file, or loading or drawing failed; `checkFigure(bytes)` names a refused file's rules |
| `lost` | the canvas's WebGL context was lost |
| `slow` | the figure's frames were too slow for this device before it had drawn well for 5 s; a figure that has is never ended by it (`src/frameTimeGuard.ts`). The look is tried again out of sight, after 1, 2 and 4 minutes and then every 5 (each wait spread by a quarter either way), and told `shown` once it has drawn well for 5 s, even after `none` |
| `unloaded` | the figure file or a look's code did not come |
| `closed` | a video failed, stopped or may not sound |

A report holds the app's look object, whose `iceServers` may hold a relay's credential: log `look.kind`, never a report.

`speak({ voice, sounds })` takes the agent's voice as an audio node and the sounds the speech service timed, which the lips follow. `FigureHandle`'s doc comments (`src/mountOptions.ts`) give each method's behaviour and ship in the types. `gesture` and `frame` take the keys of `figureGesture` and `figureFraming` (package root); the moods are those of `FigureMood` (`overnightworks-figure/look`).

**The app owns** the positioned host, the size of `host > canvas` and `host > video`, the paths, its symbol and `dispose`. **The package** adds one element to the host per look and removes it when the look ends, and writes no class or lasting style. While a video look loads, nothing opaque, the symbol included, may lie over the host, or Chromium may never draw the video. Size the canvas by a stylesheet rule your page's policy allows: a canvas without CSS size grows every frame on screens with more than one device pixel per CSS pixel.

The page may run under a strict script policy (no inline script, no `eval`, no network beyond its own origin); `img-src` then needs `blob:`. The tested script policy allows no stylesheet file and no `<style>`; under it the canvas's rule goes into a constructed sheet in `document.adoptedStyleSheets`. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) gives the exact policy and why.

## Install

Consumers pin a release's tarball by URL; every release on the [releases page](https://github.com/overnightworks/figure/releases) is immutable and holds one tarball:

```sh
pnpm add https://github.com/overnightworks/figure/releases/download/v0.14.0/overnightworks-figure-0.14.0.tgz
```

pnpm records the tarball's `sha512-` integrity in `pnpm-lock.yaml`, and npm takes the same URL; the release notes start with the value to compare, then the gzip sizes of a check-only and a check-and-show bundle.

Only figure-drawing code imports the package's dependencies, `three` and the `@pixiv` packages: check-only consumers (the package root, `overnightworks-figure/codes`, `overnightworks-figure/profile` or the command) load nothing of three.

With video looks the app also pins `overnightworks-video-browser`'s [release tarball](https://github.com/overnightworks/video/releases), in figure's `peerDependencies` range.

`overnightworks-figure/vocabulary.json` is `{"version": 1, "gestures": [...], "framings": [...], "moods": [...]}`, for non-TypeScript consumers. `version` rises only on a breaking change and a new key is additive, so read the keys you know.

## Exit codes

| Exit | Meaning | Output |
|---|---|---|
| 0 | the file passes every rule | one line on stdout |
| 1 | the file is refused | one line per refusal on stdout, starting with its code |
| 2 | no verdict: no file named, a file that cannot be read, an unknown command, an `--as` that is neither `clip` nor `room` | the reason, or the usage line `usage: figure check [--as clip\|room] <file>`, on stderr |

Without `--as` the file is a figure. The codes and the exit codes are the contract; the wording of a line is not.

## Refusal codes and profiles

`refusalDescriptions` in `src/codes.ts`, exported as `overnightworks-figure/codes`, is the closed set of refusal codes and descriptions; a refusal may carry a text naming what it found. The profile's values are `figureProfile`, `clipProfile` and `roomProfile` in `src/profile.ts`, exported as `overnightworks-figure/profile`.

- A clip is a `.vrma` file: `VRMC_vrm_animation` 1.0 with the required humanoid, at least one animation and no mesh or image.
- A room is one static GLB of meshes under nodes with unlit materials, drawn behind the figure.
- The check does not judge a room's convention: metres, +Y up, the floor at y = 0, the figure at the origin facing +Z, and the side toward the camera open or back-face culled. A room breaking it shows wrongly, corrupting nothing. The camera sees 20 m at most.

## Develop

`pnpm run stage` serves a demo page on localhost. [AGENTS.md](AGENTS.md) lists the commands, checks and rules.
