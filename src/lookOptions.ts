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

/** A video look as its app resolved it. It needs the package `overnightworks-video-browser` installed beside this one. While it loads, nothing opaque may lie over the host: a browser reports its first picture only when it paints it. */
export interface VideoLook {
	readonly kind: 'video';
	/** The path of the app's own route that makes a viewer of the agent's video session. */
	readonly path: string;
	/** The servers the viewer's media may go through. A relay's credential in them is held in memory only, let go at `dispose` and never logged. */
	readonly iceServers: readonly RTCIceServer[];
}

/** One look of an agent. The object is the look: the same object is the same look, and an equal new object is another one, tried anew, because a video session opened again may have the same path. */
export type Look = FigureLook | VideoLook;

/**
 * Why a look ended: a signal that ends a figure; `unloaded`, when a figure's file or the code that draws a look did not come; or
 * `closed`, when a video look's picture did not start, stopped, or is not allowed to play with sound.
 */
export type LookEnd = Exclude<FigureSignal, 'drawn'> | 'unloaded' | 'closed';

/** What the step tells its app. `look` is the object the app passed, a video look's `iceServers` included: an app that logs reports logs `look.kind`. */
export type LookReport =
	/** `look` is shown from now on, and the one shown before it, if any, is gone. With `carriesVoice` the agent's voice comes from it, unless it is muted, once this report has returned. */
	| { readonly state: 'shown'; readonly look: Look; readonly carriesVoice: boolean }
	/**
	 * `look` is over. With `wasShown` it was the look shown and none is shown now; without, the shown look, if any, stays. A figure look
	 * that ended with `slow` is the one that may be shown again: it is tried out of sight after 1, 2 and 4 minutes and then every 5 minutes,
	 * each wait spread by a quarter either way, and told `shown` once it has drawn well. Those tries report nothing.
	 */
	| { readonly state: 'ended'; readonly look: Look; readonly reason: LookEnd; readonly wasShown: boolean }
	/**
	 * No look is shown and none of the order is left to try, a figure look that was too slow not counted. The step rests until a new `order`
	 * starts it again with the kept facts, or such a figure is shown after all.
	 */
	| { readonly state: 'none' };

export interface LookOptions {
	/**
	 * Hears which look is shown. A look the step stops, because another replaced it or a new order left it out, gets no report of its own:
	 * the `shown` of the next look or `none` tells it. No report is delivered inside a call of `show` or of the handle, and an error this
	 * throws goes to the window's error handlers.
	 */
	readonly onReport?: (report: LookReport) => void;
}

/**
 * How an app reaches the look that is shown. `think`, `listen`, `speak`, `frame` and `mute` are states: the step keeps the last of each, a
 * look that shows starts in them, and each call reaches the shown look, which drops what it cannot show. `gesture` is a moment: it reaches
 * the shown look and is dropped while none is shown. Each call is ignored after `dispose`.
 */
export interface LookHandle extends Pick<FigureHandle, 'think' | 'listen' | 'speak' | 'gesture' | 'frame'> {
	/**
	 * Gives the step a new order of looks in place of the last. The look that is shown stays until a look ahead of it has drawn, unseen and
	 * unheard beside it; one the order leaves out stays until a look of the order has drawn or none is left. A look being tried goes on if
	 * it is still due. A look that ended is not tried again, but for a figure look that ended with `slow`: the same object keeps its wait,
	 * and it is tried while the order names it and no look ahead of it is shown.
	 */
	order(looks: readonly Look[]): void;
	/** Silences the voice a look carries, or lets it be heard; the picture goes on. A video look the browser does not let play with sound ends as `closed`. */
	mute(muted: boolean): void;
	/** Ends the step: every look being tried or shown stops, its element leaves the host, the app's looks are let go and no report follows; a second call does nothing. */
	dispose(): void;
}
