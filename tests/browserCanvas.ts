// What the browser tests share to read a drawn canvas: its pixels, the face's features in them, the mouth's opening and the colours of a room, and what they make happen to the page: reduced motion, visibility, a user's activation, a lost context and the errors the window hears; and the hosts of the look tests with what a step shown on one told.
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import type { Look, LookEnd, LookHandle, LookReport } from '../src/lookOptions.js';
import { show } from '../src/look.js';
import type { Rgba } from './glbBuilder.js';

/** The canvas's drawing buffer as RGBA bytes; read in the task that drew it, a buffer holds nothing afterwards. */
export function readPixels(canvas: HTMLCanvasElement): Uint8Array {
	const context = canvas.getContext('webgl2');
	if (context === null) throw new Error('the canvas has no WebGL 2 context');
	const pixels = new Uint8Array(canvas.width * canvas.height * 4);
	context.readPixels(0, 0, canvas.width, canvas.height, context.RGBA, context.UNSIGNED_BYTE, pixels);
	return pixels;
}

/** A feature as the screen paints it: the eyes, the nose, a dark feature (the mouth or a brow), an arm, or a sleeve. */
export type FaceFeature = 'eye' | 'nose' | 'dark' | 'arm' | 'sleeve';

/** A pixel's position on the canvas, measured from its top left corner. */
export interface Spot {
	readonly x: number;
	readonly y: number;
}

/** A pixel darker than this on every channel is a dark feature: the mouth and the brows stay below it under the light, the skin above it. */
const DARK_LIMIT = 120;
/** A pixel covered this much or more is part of a feature, not an antialiased edge against the background. */
const OPAQUE_ALPHA = 200;

/**
 * The feature a pixel paints, or undefined for the skin and the background. The eyes are blue, the nose yellow, the arms green and the sleeves magenta, all far
 * from the skin's colour under the light, and a dark pixel is a mouth or a brow.
 */
export function faceFeatureOf(pixel: readonly number[]): FaceFeature | undefined {
	const [red, green, blue, alpha] = pixel as [number, number, number, number];
	if (alpha < OPAQUE_ALPHA) return undefined;
	if (Math.max(red, green, blue) < DARK_LIMIT) return 'dark';
	if (blue > 180 && red < 150) return 'eye';
	if (red > 200 && green > 190 && blue < 150) return 'nose';
	if (green > red + 60 && green > blue + 60) return 'arm';
	if (red > 150 && blue > 120 && green < red - 80 && green < blue - 40) return 'sleeve';
	return undefined;
}

/** The spots of each face feature in a drawing buffer read from the bottom row up, measured from the top left. */
export function spotsOf(pixels: Uint8Array, width: number, height: number): Record<FaceFeature, Spot[]> {
	const spots: Record<FaceFeature, Spot[]> = { eye: [], nose: [], dark: [], arm: [], sleeve: [] };
	for (let row = 0; row < height; row++) {
		for (let column = 0; column < width; column++) {
			const offset = 4 * (row * width + column);
			const feature = faceFeatureOf(Array.from(pixels.subarray(offset, offset + 4)));
			if (feature !== undefined) spots[feature].push({ x: column, y: height - 1 - row });
		}
	}
	return spots;
}

/** How far the arms' top pixel rises, in pixels at a canvas 200 wide, for a test to call an arm raised. */
export const raisedPixels = 20;

/** The longest a test waits for something the page does on its own. */
export const settleMilliseconds = 5000;

/** The row of the arms' highest pixel. */
export function armTop(features: Record<FaceFeature, Spot[]>): number {
	return Math.min(...features.arm.map((spot) => spot.y));
}

const speakers: HTMLElement[] = [];

/** Puts a small element of the page at `x` and `y` CSS pixels from the viewport's top left, in the page's body or detached when `attach` is false; `removeSpeakers` takes it away. */
export function speakerAt(x: number, y: number, attach = true): HTMLElement {
	const speaker = document.createElement('div');
	speaker.style.cssText = `position: fixed; left: ${x}px; top: ${y}px; width: 20px; height: 20px`;
	if (attach) document.body.append(speaker);
	speakers.push(speaker);
	return speaker;
}

/** Has `removeSpeakers` take away an element a test made itself as a speaker or the speaker's ancestor. */
export function trackSpeaker(element: HTMLElement): void {
	speakers.push(element);
}

/** Removes every element `speakerAt` and `trackSpeaker` collected, for a test's `afterEach`. */
export function removeSpeakers(): void {
	speakers.splice(0).forEach((speaker) => speaker.remove());
}

/** The number of spots and their mean position. */
export function centreOf(spots: readonly Spot[]): { count: number; x: number; y: number } {
	const sum = spots.reduce((total, { x, y }) => ({ x: total.x + x, y: total.y + y }), { x: 0, y: 0 });
	return { count: spots.length, x: sum.x / spots.length, y: sum.y / spots.length };
}

/** How far from the nose's column, in pixels at a canvas 200 wide, a dark pixel still belongs to the mouth rather than to a corner of it. */
const MOUTH_REACH = 6;

/** The mouth's dark pixels: those below the nose and within `MOUTH_REACH` of its column, where the mouth is the only dark feature. */
function mouthPixels(spots: Record<FaceFeature, Spot[]>): Spot[] {
	const nose = centreOf(spots.nose);
	return spots.dark.filter(({ x, y }) => y > nose.y && Math.abs(x - nose.x) <= MOUTH_REACH);
}

/** How many rows the mouth covers. */
export function mouthRows(spots: Record<FaceFeature, Spot[]>): number {
	return new Set(mouthPixels(spots).map(({ y }) => y)).size;
}

/** How far below the nose's centre the mouth's lowest row lies, in pixels. */
export function mouthDepthBelowNose(spots: Record<FaceFeature, Spot[]>): number {
	return Math.max(...mouthPixels(spots).map(({ y }) => y)) - centreOf(spots.nose).y;
}

/** The RGBA of the pixel `fromLeft` columns from the left and `fromTop` rows from the top of a drawing buffer read from the bottom row up. */
export function pixelAt(pixels: Uint8Array, width: number, height: number, fromLeft: number, fromTop: number): readonly [number, number, number, number] {
	const offset = 4 * ((height - 1 - fromTop) * width + fromLeft);
	return [pixels[offset]!, pixels[offset + 1]!, pixels[offset + 2]!, pixels[offset + 3]!];
}

/** Whether the pixels hold any the figure covers: a buffer nothing was drawn into is transparent everywhere. */
export function coversSomething(pixels: Uint8Array): boolean {
	return pixels.some((value, index) => index % 4 === 3 && value > 0);
}

/** Sets the page's `prefers-reduced-motion` to `reduce` through the browser's own media emulation, which is what a person's setting reaches the package as. */
export async function emulateReducedMotion(): Promise<void> {
	await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
}

/** Sets the document's visibility state and fires its `visibilitychange` event, as a tab switch does. */
export function setPageVisibility(state: 'hidden' | 'visible'): void {
	Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
	document.dispatchEvent(new Event('visibilitychange'));
}

/** Gives the document its own visibility state back, so the next test sees the browser's. */
export function restorePageVisibility(): void {
	Reflect.deleteProperty(document, 'visibilityState');
}

/** How far, in pixels, a dark pixel of one picture may lie from one of the other, once both are measured from the nose, and still be the same feature. */
const SAME_FEATURE_REACH = 1;

/**
 * How many dark pixels (the mouth, its corners and the brows) of either picture have none of the other within `SAME_FEATURE_REACH`, each
 * measured from its own picture's nose, so a head that moved as a whole changes little and a feature that moved on the face changes much.
 */
export function faceDifference(first: Record<FaceFeature, Spot[]>, second: Record<FaceFeature, Spot[]>): number {
	const fromNose = (spots: Record<FaceFeature, Spot[]>) => {
		const nose = centreOf(spots.nose);
		return spots.dark.map(({ x, y }) => ({ x: x - nose.x, y: y - nose.y }));
	};
	const unmatched = (from: readonly Spot[], to: readonly Spot[]) =>
		from.filter((spot) => !to.some((other) => Math.abs(other.x - spot.x) <= SAME_FEATURE_REACH && Math.abs(other.y - spot.y) <= SAME_FEATURE_REACH)).length;
	const [firstDark, secondDark] = [fromNose(first), fromNose(second)];
	return unmatched(firstDark, secondDark) + unmatched(secondDark, firstDark);
}

/** The page's own frame request, captured before a test patches it, which a watch waits on without counting it and restores on ending. */
export const requestFrameOwn = window.requestAnimationFrame;

/** Resolves in the page's next frame, through its own frame request. */
export function nextFrame(): Promise<void> {
	return new Promise((resolve) => requestFrameOwn.call(window, () => resolve()));
}

export interface FrameClock {
	/** The animation frames the figure asked for since the clock began. */
	readonly requested: number;
	/** The animation frames asked for and not yet run or cancelled. */
	readonly pending: number;
	/** Moves the time on by `milliseconds` and runs the frames pending before the move, each with the new time. */
	advance(milliseconds: number): void;
	/** Sets the time the next `advance` counts from, with no frame run. */
	setTime(milliseconds: number): void;
	/** Gives back the real `performance.now` and frame functions. */
	restore(): void;
}

/**
 * Replaces `performance.now` and the animation frame functions with a clock the test moves, so a frame interval is the one the test
 * drives, starting at `startMilliseconds`. `restore` gives the real functions back.
 */
export function fakeFrameClock(startMilliseconds = 0): FrameClock {
	const realNow = performance.now;
	const realRequestFrame = window.requestAnimationFrame;
	const realCancelFrame = window.cancelAnimationFrame;
	let now = startMilliseconds;
	let nextId = 1;
	let pending = new Map<number, FrameRequestCallback>();
	let requested = 0;
	performance.now = () => now;
	window.requestAnimationFrame = (callback) => {
		requested++;
		const id = nextId++;
		pending.set(id, callback);
		return id;
	};
	window.cancelAnimationFrame = (id) => {
		pending.delete(id);
	};
	return {
		get requested() {
			return requested;
		},
		get pending() {
			return pending.size;
		},
		advance(milliseconds) {
			now += milliseconds;
			const due = [...pending.values()];
			pending = new Map();
			for (const callback of due) callback(now);
		},
		setTime(milliseconds) {
			now = milliseconds;
		},
		restore() {
			performance.now = realNow;
			window.requestAnimationFrame = realRequestFrame;
			window.cancelAnimationFrame = realCancelFrame;
		}
	};
}

/** Installs a fake frame clock before each test and restores the real functions after it, and hands each test's clock to `receive`. */
export function useFakeFrameClock(receive: (clock: FrameClock) => void): void {
	let clock: FrameClock | undefined;
	beforeEach(() => {
		clock = fakeFrameClock();
		receive(clock);
	});
	afterEach(() => clock?.restore());
}

/** The milliseconds one step of a stepped clock lasts by default: a frame at 60 Hz. */
export const steppedFrameMilliseconds = 1000 / 60;

/**
 * Takes the figures' frames over from the page's clock: a fake clock that the test steps. A frame the page's clock still holds for the figure
 * runs before the first step, so the figure's next request lands on the fake; the clock then stands at `figureMilliseconds()`, the time of the
 * figure's last frame, so its first step lasts one step like every other and not as long as the figure's frames fell behind the page's.
 */
export async function takeOverFrames(figureMilliseconds: () => number = () => performance.now()): Promise<FrameClock> {
	const clock = fakeFrameClock(performance.now());
	await nextFrame();
	clock.setTime(figureMilliseconds());
	return clock;
}

/** Moves a stepped clock on by one frame of `milliseconds`, otherwise at 60 Hz, and returns the face features of what the figure drew on `canvas` in that step; a canvas that holds nothing yet reads as empty. */
export function featuresOfStep(clock: FrameClock, canvas: HTMLCanvasElement, milliseconds = steppedFrameMilliseconds): Record<FaceFeature, Spot[]> {
	clock.advance(milliseconds);
	return spotsOf(readPixels(canvas), canvas.width, canvas.height);
}

/** How many pixels the span between the outer edges of the eyes, at a canvas 200 wide, may differ between two pictures of one framing: the idle glance turns the head a little. */
export const sameFramingPixels = 4;

/** The span between the outer edges of the eyes in a picture: the narrower the framing, the wider the span; a picture that shows no eye, or the one column of a lid still closing, has no span. */
export function eyeSpan(features: Record<FaceFeature, Spot[]>): number | undefined {
	const columns = features.eye.map((spot) => spot.x);
	const span = Math.max(...columns) - Math.min(...columns);
	return span > sameFramingPixels ? span : undefined;
}

/** Whether a picture shows an arm raised above where `resting` shows it. */
export function isRaised(features: Record<FaceFeature, Spot[]>, resting: Record<FaceFeature, Spot[]>): boolean {
	return armTop(features) < armTop(resting) - raisedPixels;
}

/** The colours the tests give a room's floor and wall, which is what a pixel the figure does not cover shows of it. */
export const green: Rgba = [30, 200, 40, 255];
export const red: Rgba = [200, 30, 40, 255];

/** How far the dominant channel of a pixel exceeds the others for it to count as that colour. */
const dominance = 80;
export const isGreen = ([r, g, b, a]: readonly number[]) => a === 255 && g! > r! + dominance && g! > b! + dominance;
export const isRed = ([r, g, b, a]: readonly number[]) => a === 255 && r! > g! + dominance && r! > b! + dominance;
export const isTransparent = (pixel: readonly number[]) => pixel[3] === 0;

/** The pixel at the left edge, in the middle of the picture, which the figure never covers. */
export function edgeOf({ pixels, width, height }: { pixels: Uint8Array; width: number; height: number }) {
	return pixelAt(pixels, width, height, 3, Math.floor(height / 2));
}

const lookHosts: HTMLElement[] = [];
let lookStylesheet: HTMLStyleElement | undefined;

/** Appends a host as an app gives the look step one: positioned, with a `<canvas>` or a `<video>` in it 200 by 250 pixels. */
export function appendLookHost(): HTMLElement {
	if (lookStylesheet === undefined) {
		lookStylesheet = document.head.appendChild(document.createElement('style'));
		lookStylesheet.textContent = '.look-host { position: relative; } .look-host > :is(canvas, video) { display: block; width: 200px; height: 250px; }';
	}
	const host = document.createElement('div');
	host.className = 'look-host';
	document.body.append(host);
	lookHosts.push(host);
	return host;
}

/** Removes every host `appendLookHost` made, and their stylesheet. */
export function removeLookHosts(): void {
	lookHosts.splice(0).forEach((host) => host.remove());
	lookStylesheet?.remove();
	lookStylesheet = undefined;
}

/** Whether `element` lies outside the host's layout and is too faint to be seen: at most one part in a hundred. */
export const isOutOfSight = (element: HTMLElement): boolean => element.style.position === 'absolute' && Number(element.style.opacity) <= 0.01;

export const shown = (look: Look): LookReport => ({ state: 'shown', look, carriesVoice: look.kind === 'video' });
export const ended = (look: Look, reason: LookEnd, wasShown = false): LookReport => ({ state: 'ended', look, reason, wasShown });

/** A step of `show` over `looks` on a host of its own, with what it told; `onReport` hears each report as the app would. */
export function showReported(looks: readonly Look[], onReport: (report: LookReport, host: HTMLElement, step: LookHandle) => void = () => {}) {
	const host = appendLookHost();
	const reports: LookReport[] = [];
	const step: LookHandle = show(host, looks, {
		onReport: (report) => {
			reports.push(report);
			onReport(report, host, step);
		}
	});
	return {
		host,
		step,
		reports,
		canvas: () => host.querySelector('canvas')!,
		video: () => host.querySelector('video')!,
		/** The tags of the elements in the host. */
		elements: () => [...host.children].map((child) => child.tagName),
		/** Waits until the reports are `expected`. */
		reported: (...expected: LookReport[]) => vi.waitFor(() => expect(reports).toEqual(expected), { timeout: 30_000 })
	};
}

/** Resolves with the next `tag` element added to `host`, in the task that added it, so before the look that added it is shown. */
export function elementAppears<Tag extends 'canvas' | 'video'>(host: HTMLElement, tag: Tag): Promise<HTMLElementTagNameMap[Tag]> {
	return new Promise((resolve) => {
		const observer = new MutationObserver((changes) => {
			const added = changes.flatMap((change) => [...change.addedNodes]).find((node) => node.nodeName === tag.toUpperCase());
			if (added === undefined) return;
			observer.disconnect();
			resolve(added as HTMLElementTagNameMap[Tag]);
		});
		observer.observe(host, { childList: true });
	});
}

/** Gives the page a user activation, which the browser requires before an audio context runs. */
export async function activatePage(): Promise<void> {
	const button = document.createElement('button');
	document.body.append(button);
	await userEvent.click(button);
	button.remove();
}

/**
 * Makes the canvas's context lost, as a GPU reset does, and gives the extension that restores it: a lost context gives no
 * extensions, so the restore uses this one. The browser delivers the loss event in a later task.
 */
export function loseContext(canvas: HTMLCanvasElement): WEBGL_lose_context {
	const extension = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
	if (!extension) throw new Error('the canvas has no WEBGL_lose_context extension');
	extension.loseContext();
	return extension;
}

/** Collects the errors reported to the window's error handlers and keeps them from the page's own handling; `stop` ends the collecting. */
export function collectWindowErrors(): { reported: unknown[]; stop: () => void } {
	const reported: unknown[] = [];
	const report = (event: ErrorEvent) => {
		event.preventDefault();
		event.stopImmediatePropagation();
		reported.push(event.error);
	};
	window.addEventListener('error', report, { capture: true });
	return { reported, stop: () => window.removeEventListener('error', report, { capture: true }) };
}
