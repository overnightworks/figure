// What the browser tests share to watch drawn figures: mounting on canvases, reading each canvas in the task that drew it, and ending the figures.
import { expect, vi } from 'vitest';
import { mount } from '../src/draw.js';
import type { FigureHandle, MountOptions } from '../src/mountOptions.js';
import { loadClip } from '../src/clipLoader.js';
import { mountWithLoads, type ClipLoad, type RoomLoad } from '../src/figureMount.js';
import { loadRoom } from '../src/roomLoader.js';
import { buildConformantVrm } from './figureFixtures.js';
import { slowMedianMilliseconds } from '../src/frameTimeGuard.js';
import { coversSomething, eyeSpan, isRaised, readPixels, spotsOf, featuresOfStep, takeOverFrames, type FaceFeature, type FrameClock, type Spot, nextFrame, requestFrameOwn } from './browserCanvas.js';
import { seededRandom } from './figureMotionWatch.js';

/** The milliseconds a frame lasts when the watch makes the frames slow: far past what the frame-time guard keeps. */
const slowFrameMilliseconds = 60;

/** The most a frame the watch hands to a figure lasts unless it makes the frames slow: not past the median the frame-time guard keeps, so a slow runner never ends the figure under test. */
const longestKeptFrameMilliseconds = slowMedianMilliseconds;

/** The drawing buffer of a frame as RGBA bytes, read from the bottom row up. */
export interface Picture {
	readonly width: number;
	readonly height: number;
	readonly pixels: Uint8Array;
}

/** The steps of 60 Hz watched after a change of framing, enough seconds for it to arrive. */
const arrivalSteps = 8 * 60;
/** The figure's own seconds a framing may take to settle. */
const settleSeconds = 8;
/** How far the eye span may move between two pictures for a framing to count as arrived. */
const settledPixels = 1;

/** Resolves on the page's frame after the viewport observer reports `canvas` in view, by when the loop of a figure drawn on it has started: the figure's own observer reports with this one, in no set order. */
export function loopStarted(canvas: HTMLCanvasElement): Promise<void> {
	return new Promise((resolve) => {
		const observer = new IntersectionObserver((entries) => {
			if (entries.at(-1)?.isIntersecting !== true) return;
			observer.disconnect();
			requestFrameOwn.call(window, () => resolve());
		});
		observer.observe(canvas);
	});
}

/** A figure the watch mounted, with the canvas it is drawn on. */
export interface WatchedFigure {
	readonly canvas: HTMLCanvasElement;
	readonly handle: FigureHandle;
}

export interface FigureWatch {
	/** Mounts a 200 by 250 pixel canvas into the page and draws the figure of `bytes` on it, with the mount `options`; with `load` the parse of a clip's bytes is `load` and with `loadRoomBytes` the parse of a room's, otherwise they are figure's own. */
	mountFigure(bytes?: Uint8Array, options?: MountOptions, load?: ClipLoad, loadRoomBytes?: RoomLoad): Promise<WatchedFigure>;
	/** Watches `canvas`, which something else made and draws on, and keeps the picture it holds now, so call it in the task that drew the first one. */
	watchCanvas(canvas: HTMLCanvasElement): void;
	/** The picture the first frame drawn after this call shows on `canvas`, with no frames waited for beyond it. */
	pictureOfNextFrame(canvas: HTMLCanvasElement): Promise<Picture>;
	/** The face features of the next picture `canvas` shows after the frames the watch has seen by now, read in the task that drew it. */
	featuresNow(canvas: HTMLCanvasElement): Promise<Record<FaceFeature, Spot[]>>;
	/** The face features of the picture the first frame drawn after this call shows on `canvas`, with no frames waited for beyond it. */
	featuresOfNextFrame(canvas: HTMLCanvasElement): Promise<Record<FaceFeature, Spot[]>>;
	/** Takes the frames over from the page's clock, so every machine sees the same pictures, and `featuresNow` and `featuresOfNextFrame` wait for frames that no longer come; a test that calls the figure before its first step takes over first, or the page's real frame that the takeover waits for eases the call by the runner's frame time. Taking over again does nothing. */
	takeOverFrames(): Promise<void>;
	/** The face features of the picture the figures draw in one more step of `milliseconds`, otherwise of 60 Hz; the first call takes the frames over. A canvas that has drawn nothing reads as no features. */
	featuresOfNextStep(canvas: HTMLCanvasElement, milliseconds?: number): Promise<Record<FaceFeature, Spot[]>>;
	/** The frames the figures have asked for on the stepped clock and not yet had run: none while a figure's loop has not started, which the page's rendering update starts, and no step draws before it has. */
	framesPending(): number;
	/** The seconds the frames handed to the figures add up to since the first: the figures' own time, which on a slow runner falls behind the page's. */
	figureSeconds(): number;
	/** Stops reading, disposes the figures and removes their canvases. */
	end(): void;
}

/** The frame times a watched figure is handed from the page's own: the page's, but never a frame longer than `longestKeptFrameMilliseconds` after the one before, so a slow runner cannot end the figure under test; with `slow` every frame lasts `slowFrameMilliseconds`. */
export function handedFrameTimes(slow = false): (pageTime: number) => number {
	let handedTime: number | undefined;
	return (pageTime) => {
		const previousTime = handedTime ?? pageTime;
		handedTime = slow ? previousTime + slowFrameMilliseconds : Math.min(pageTime, previousTime + longestKeptFrameMilliseconds);
		return handedTime;
	};
}

/** The frame times `handedFrameTimes` hands, and the seconds they add up to since the first. */
function countedFrameTimes(slow: boolean): { hand(pageTime: number): number; seconds(): number; milliseconds(): number } {
	const handTime = handedFrameTimes(slow);
	let firstMilliseconds: number | undefined;
	let lastMilliseconds = 0;
	return {
		hand(pageTime) {
			lastMilliseconds = handTime(pageTime);
			firstMilliseconds ??= lastMilliseconds;
			return lastMilliseconds;
		},
		milliseconds: () => lastMilliseconds,
		seconds: () => (firstMilliseconds === undefined ? 0 : (lastMilliseconds - firstMilliseconds) / 1000)
	};
}

function featuresOfPicture({ pixels, width, height }: Picture): Record<FaceFeature, Spot[]> {
	return spotsOf(pixels, width, height);
}

/** A 200 by 250 pixel canvas appended to the page. */
export function appendWatchCanvas(): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.style.width = '200px';
	canvas.style.height = '250px';
	document.body.append(canvas);
	return canvas;
}

/** Keeps the canvas's picture in `shown` if a frame drew it just now; a canvas whose figure has not drawn this frame holds nothing. */
function keepIfDrawn(shown: Map<HTMLCanvasElement, Picture>, canvas: HTMLCanvasElement): void {
	const pixels = readPixels(canvas);
	if (coversSomething(pixels)) shown.set(canvas, { width: canvas.width, height: canvas.height, pixels });
}

/** Mounts the figure of `bytes` on `canvas`; with `load` or `loadRoomBytes` the parses are those, otherwise figure's own. */
function mountFigureOn(canvas: HTMLCanvasElement, bytes: Uint8Array, options?: MountOptions, load?: ClipLoad, loadRoomBytes?: RoomLoad): Promise<FigureHandle> {
	return load === undefined && loadRoomBytes === undefined
		? mount(canvas, bytes, options)
		: mountWithLoads({ clip: load ?? loadClip, room: loadRoomBytes ?? loadRoom }, canvas, bytes, options);
}

/** The share at which a figure's first thought is the chin pose, whatever else it draws alike. */
export const chinPoseShare = 0.6;

/**
 * Has `Math.random`, already mocked, give numbers close to `share` from now on, so a figure mounted after draws the same every time: at 0
 * it reacts and nods soonest and smallest. The numbers differ a little, since three draws its objects' ids from the same source.
 */
export function drawNear(share: number): void {
	const spread = seededRandom(7);
	vi.mocked(Math.random).mockImplementation(() => share + spread() * 1e-6);
}

/** Starts a watch; `slowFrames` hands the figures frame times that make them too slow to keep, otherwise the frame times follow the page's but for any frame longer than `longestKeptFrameMilliseconds`. */
export function startFigureWatch(slowFrames = false): FigureWatch {
	const canvases: HTMLCanvasElement[] = [];
	const handles: FigureHandle[] = [];
	const shown = new Map<HTMLCanvasElement, Picture>();
	let frames = 0, steppedClock: FrameClock | undefined;
	const frameClock = countedFrameTimes(slowFrames);
	vi.spyOn(Math, 'random').mockImplementation(seededRandom(7));
	// A figure that resumes counts its next frame from `performance.now`; the frames it is handed lag the page's, so the page's clock would make that frame last a negative time and fling the camera.
	const pageNow = performance.now.bind(performance);
	vi.spyOn(performance, 'now').mockImplementation(() => (frames > 0 ? frameClock.milliseconds() : pageNow()));
	window.requestAnimationFrame = (callback) =>
		requestFrameOwn.call(window, (time) => {
			callback(frameClock.hand(time));
			frames++;
			canvases.forEach((canvas) => keepIfDrawn(shown, canvas));
		});

	const steppedFrames = async () => (steppedClock ??= await takeOverFrames(frameClock.milliseconds));

	return {
		async mountFigure(bytes = buildConformantVrm(), options, load, loadRoomBytes) {
			const canvas = appendWatchCanvas();
			const handle = await mountFigureOn(canvas, bytes, options, load, loadRoomBytes);
			// The figure draws once before `mount` returns; the buffer still holds that first frame in the task that drew it.
			this.watchCanvas(canvas);
			handles.push(handle);
			return { canvas, handle };
		},
		watchCanvas(canvas) {
			canvases.push(canvas);
			keepIfDrawn(shown, canvas);
		},
		async featuresNow(canvas) {
			const after = frames + 2;
			await vi.waitFor(() => expect(frames).toBeGreaterThan(after), { timeout: 5000 });
			return featuresOfPicture(shown.get(canvas)!);
		},
		async pictureOfNextFrame(canvas) {
			// The figure's own frame request is older than this one, so its frame draws and is read before this callback runs.
			await nextFrame();
			return shown.get(canvas)!;
		},
		async featuresOfNextFrame(canvas) {
			return featuresOfPicture(await this.pictureOfNextFrame(canvas));
		},
		takeOverFrames: async () => void (await steppedFrames()),
		featuresOfNextStep: async (canvas, milliseconds) => featuresOfStep(await steppedFrames(), canvas, milliseconds),
		framesPending: () => steppedClock?.pending ?? 0,
		figureSeconds: () => frameClock.seconds(),
		end() {
			steppedClock?.restore();
			window.requestAnimationFrame = requestFrameOwn;
			vi.restoreAllMocks();
			handles.splice(0).forEach((handle) => handle.dispose());
			canvases.splice(0).forEach((canvas) => canvas.remove());
		}
	};
}

/** The eye span of the picture a figure mounted in `framing` shows once it has stopped changing; a picture without both eyes (a blink) is skipped, and the wait counts the figure's own seconds. The figure ends and its canvas leaves the page, so the canvases a test mounts next stay in the viewport, where a figure draws. */
export async function eyeSpanMountedIn(watch: FigureWatch, framing?: unknown): Promise<number> {
	const { canvas, handle } = await watch.mountFigure(undefined, { framing: framing as MountOptions['framing'] });
	try {
		const start = watch.figureSeconds();
		let previous: number | undefined;
		while (watch.figureSeconds() - start < settleSeconds) {
			const span = eyeSpan(await watch.featuresNow(canvas));
			if (span !== undefined && previous !== undefined && Math.abs(span - previous) <= settledPixels) return span;
			previous = span;
		}
		throw new Error(`the eye span did not settle within ${settleSeconds} figure seconds`);
	} finally {
		handle.dispose();
		canvas.remove();
	}
}

/** The eye span of the next picture `canvas` shows that has eyes: a picture without both eyes has no span, so it is waited past. */
export async function eyeSpanNow(watch: FigureWatch, canvas: HTMLCanvasElement): Promise<number> {
	for (;;) {
		const span = eyeSpan(await watch.featuresNow(canvas));
		if (span !== undefined) return span;
	}
}

/** The eye spans of the pictures the figure draws in steps of 60 Hz until one satisfies `arrived`; a picture without both eyes (a blink) is skipped, and a figure that does not arrive within 8 s of steps fails. */
export async function eyeSpansUntil(watch: FigureWatch, canvas: HTMLCanvasElement, arrived: (span: number) => boolean): Promise<number[]> {
	const spans: number[] = [];
	for (let step = 0; step < arrivalSteps; step++) {
		const span = eyeSpan(await watch.featuresOfNextStep(canvas));
		if (span === undefined) continue;
		spans.push(span);
		if (arrived(span)) return spans;
	}
	throw new Error(`the eye span did not arrive within ${arrivalSteps} steps`);
}

/** The features of the last picture `canvas` shows over the next `seconds` of the figure's time, which falls behind the page's on a slow runner. */
export async function featuresAfter(watch: FigureWatch, canvas: HTMLCanvasElement, seconds: number): Promise<Record<FaceFeature, Spot[]>> {
	const start = watch.figureSeconds();
	let features = await watch.featuresOfNextFrame(canvas);
	while (watch.figureSeconds() - start < seconds) features = await watch.featuresOfNextFrame(canvas);
	return features;
}

/** Whether any picture over the next `seconds` of the figure's time shows an arm raised above where `resting` shows it. */
export async function raisedWithin(watch: FigureWatch, canvas: HTMLCanvasElement, resting: Record<FaceFeature, Spot[]>, seconds: number): Promise<boolean> {
	const start = watch.figureSeconds();
	let raised = false;
	while (watch.figureSeconds() - start < seconds) raised = isRaised(await watch.featuresOfNextFrame(canvas), resting) || raised;
	return raised;
}
