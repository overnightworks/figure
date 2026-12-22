import type { FigureGesture } from './gestures.js';
import type { FigureHandle } from './mountOptions.js';
import type { FigureSignal } from './signals.js';

/** A figure look as its app resolved it: paths the app itself serves for the file, for the persona's clips by the gesture each replaces, and for the room. */
export interface FigureLook {
	readonly kind: 'figure';
	/** The path of the figure file. It is loading until the path answers: the file has no deadline. */
	readonly path: string;
	/** The path of each of the persona's clips, by the gesture it replaces. A clip that fails, or is not there 10 s after the look was tried, is left out and figure's own gesture plays. */
	readonly gestures?: Readonly<Partial<Record<FigureGesture, string>>>;
	/** The path of the persona's room. The figure does not wait for it, and a room that fails shows none. */
	readonly room?: string;
}

export type Look = FigureLook;

/** Why a look ended: a signal that ends a figure, or `unloaded`, when its file or the code that draws it did not come. */
export type LookEnd = Exclude<FigureSignal, 'drawn'> | 'unloaded';

/** What the step tells its app. `look` is the object the app passed. */
export type LookReport =
	| { readonly state: 'shown'; readonly look: Look }
	| { readonly state: 'ended'; readonly look: Look; readonly reason: LookEnd }
	| { readonly state: 'none' };

export interface LookOptions {
	/**
	 * Hears which look is shown. A look gets at most one `shown` and at most one `ended`, in that order, and one that never showed gets
	 * `ended` alone; `none` comes once, when no look is shown and none is left. No report is delivered before `show` has returned, and an
	 * error this throws goes to the window's error handlers.
	 */
	readonly onReport?: (report: LookReport) => void;
}

/**
 * How an app reaches the look that is shown. `think`, `listen`, `speak` and `frame` are states: the step keeps the last of each, a look
 * that shows starts in them, and each call reaches the shown look. `gesture` is a moment: it reaches the shown look and is dropped while
 * none is shown. Each of them is ignored after `none` and after `dispose`.
 */
export interface LookHandle extends Pick<FigureHandle, 'think' | 'listen' | 'speak' | 'gesture' | 'frame'> {
	/** Ends the step: the look being tried or shown stops, its element leaves the host and no report follows; a second call does nothing. */
	dispose(): void;
}
