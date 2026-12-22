import { figureLookWith, loadDrawing } from './figureLook.js';
import type { Look, LookHandle, LookOptions } from './lookOptions.js';
import { runLooks } from './lookStep.js';

export type { FigureLook, Look, LookEnd, LookHandle, LookOptions, LookReport } from './lookOptions.js';
export type { FigureMood } from './expressions.js';
export type { FigureFraming } from './framings.js';
export type { FigureGesture } from './gestures.js';
export type { SpokenSound, SpokenSounds } from './mountOptions.js';

const figureLook = figureLookWith(loadDrawing);

/** The code a look of each kind needs before it can show. */
const codeOfKind: Readonly<Record<Look['kind'], () => Promise<unknown>>> = { figure: loadDrawing };

/**
 * Shows the first of `looks` that draws, in the order given, in `host`, which holds nothing else: a figure look is drawn into a
 * `<canvas>` added to it, whose size the app's stylesheet gives. A look that ends is not tried again, and the next one follows. One step
 * lives on a host at a time: the app disposes a step, or waits for its `none`, before it calls `show` on that host again. It returns the
 * handle at once and never throws.
 */
export function show(host: HTMLElement, looks: readonly Look[], options?: LookOptions): LookHandle {
	const onReport = options?.onReport;
	return runLooks(figureLook, host, looks, (report) => {
		try {
			onReport?.(report);
		} catch (error) {
			reportError(error);
		}
	});
}

/** Loads the code a look of `kind` needs, ahead of the first `show`; a load that fails shows as `unloaded` when such a look is tried. */
export function preload(kind: Look['kind']): void {
	codeOfKind[kind]().catch(() => undefined);
}
