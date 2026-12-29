import { figureLookWith, loadDrawing } from './figureLook.js';
import type { Look, LookHandle, LookOptions, LookReport } from './lookOptions.js';
import { runLooks, type LookStart } from './lookStep.js';
import { loadWatch, videoLookWith } from './videoLook.js';

export type { FigureLook, Look, LookEnd, LookHandle, LookOptions, LookReport, VideoLook } from './lookOptions.js';
export type { FigureMood } from './expressions.js';
export type { FigureFraming } from './framings.js';
export type { FigureGesture } from './gestures.js';
export type { SpokenSound, SpokenSounds } from './mountOptions.js';

const figureLook = figureLookWith(loadDrawing);
const videoLook = videoLookWith(loadWatch);

/** Tries a look by its kind. */
const startLook: LookStart = (host, look, facts, tell, returning) =>
	look.kind === 'video' ? videoLook(host, look, facts, tell, returning) : figureLook(host, look, facts, tell, returning);

/** The code a look of each kind needs before it can show. */
const codeOfKind: Readonly<Record<Look['kind'], () => Promise<unknown>>> = { figure: loadDrawing, video: loadWatch };

/**
 * Shows an agent's looks in `host`, a positioned element that holds nothing else: the first of `looks` that draws, in the order given. While
 * a video look loads, the figure behind it is tried too and stands in until the video has drawn. A look is one element added to the host, a
 * `<canvas>` or a `<video>`, whose size the app's stylesheet gives; it stays out of sight and out of the layout until it is shown. One step
 * lives on a host at a time: the app disposes a step before it calls `show` on that host again. It returns the handle at once and never throws.
 */
export function show(host: HTMLElement, looks: readonly Look[], options?: LookOptions): LookHandle {
	const onReport = options?.onReport;
	const report = (told: LookReport) => {
		try {
			onReport?.(told);
		} catch (error) {
			reportError(error);
		}
	};
	return runLooks(startLook, host, looks, report, Math.random);
}

/** Loads the code a look of `kind` needs, ahead of the first `show`; a load that fails shows as `unloaded` when such a look is tried. */
export function preload(kind: Look['kind']): void {
	codeOfKind[kind]().catch(() => undefined);
}
