import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { buildConformantVrm, buildVrmGlbWithImages } from '../tests/figureFixtures.js';
import { buildFigureTexturePng } from '../tests/glbBuilder.js';
import { armTop, centreOf, coversSomething, raisedPixels, removeSpeakers, speakerAt, trackSpeaker, emulateReducedMotion, mouthDepthBelowNose, readPixels, spotsOf, type FaceFeature, type Spot, nextFrame, requestFrameOwn, featuresOfStep, useFakeFrameClock, steppedFrameMilliseconds, type FrameClock } from '../tests/browserCanvas.js';
import { chinPoseShare, drawNear, appendWatchCanvas, handedFrameTimes, type Picture } from '../tests/figureWatch.js';
import { seededRandom } from '../tests/figureMotionWatch.js';
import { mount } from './draw.js';
import type { FigureHandle } from './mountOptions.js';
import { figureSignal, type FigureSignal } from './signals.js';
import { frameWindowLength } from './frameTimeGuard.js';

/** How far the nose has to move to the side or up, in pixels at a canvas 200 wide, for a test to call it turned, and how near its resting place it has to be to call it back. */
const turnedPixels = { side: 10, up: 4 };
const backPixels = 4;
/** How long the idle glance holds the head aside at most, plus the head's ease back: a nose that is away only because of it is back within this many milliseconds. */
const glanceHoldMilliseconds = 3000;
/** A lowered arm hangs from its shoulder, so its pixels run this far down at 200 px wide; a T-pose arm is only as thick as its bone, about 30 px. */
const armHangPixels = 60;
/** The arm of a hand at the chin reaches no further than this far below the mouth's lowest row, in pixels at a canvas 200 wide. */
const chinReachPixels = 25;
/** A hand at the chin lies beside the face: its top rows are on one side of the nose's column and no further from it than this many spans between the outer edges of the eyes; a wave reaches out wider, so its bound is looser. */
const besideFaceEyeSpans = 1.5;
/** The frames after which a spring-bone sleeve has settled into its rest shape. */
const settlingFrames = 60;
/** How many of a figure's first drawn frames the sleeve test compares with the settled one. */
const earlyFrames = 3;
/** A nod lifts the nose about 7 px at a canvas 200 wide and brings it back within its 0.9 seconds: the test asks for a dip and a return of `nodPixels` each, the return within `nodReturnSteps` steps of 60 Hz, half a nod. The trace holds the reaction, the wait for the first nod and the whole nod of a figure drawing at `middleShare`. */
const nodPixels = 3;
const nodTraceSteps = 180;
const nodReturnSteps = 27;
/** The share at which a figure draws the middle of every range. */
const middleShare = 0.5;
/** The pictures the reduced-motion test reads with no speaker and again with one: each trace is longer than a nod at 60 frames a second, and the two together are as many frames as the nod test reads, so a slow runner stays within the test's time. */
const reducedTraceSamples = 30;
/** The pictures a listening figure takes to reach its pose under reduced motion, after which its nose holds still. */
const settledFromSample = 2;
/** The most steps of 60 Hz a test lets a nose take to reach where it expects it: ten seconds of the figure's time. */
const mostSteps = 600;
/** How many steps of 60 Hz pass between two reads of the nose while a test waits for it, since analysing the picture for the nose's spots is the costly part of a step. */
const stepsPerRead = 6;

describe('a figure driven by the host', () => {
	const canvases: HTMLCanvasElement[] = [];
	const handles: FigureHandle[] = [];
	const iframes: HTMLIFrameElement[] = [];
	/** What each watched canvas held when the figure drew it for the first `earlyFrames` times. */
	const shownEarly = new Map<HTMLCanvasElement, Picture[]>();
	/** What each watched canvas held when the figure last drew it, read in the frame's own task, where the buffer still holds the picture. */
	const shown = new Map<HTMLCanvasElement, Picture>();
	let frames = 0;
	/** The clock that steps the figures' frames, standing before a figure mounts so its own time starts at its first frame and runs only as the steps move it; undefined for a test that needs the page's frames. */
	let clock: FrameClock | undefined;
	/** The canvas whose next drawn picture a test waits for, and that picture once the figure drew it. */
	let firstFrameWaited: { canvas: HTMLCanvasElement; picture?: Picture } | undefined;

	beforeEach(() => {
		frames = 0;
		firstFrameWaited = undefined;
		shown.clear();
		shownEarly.clear();
		// A seeded source of chance keeps the idle glance and the blink the same in every run.
		vi.spyOn(Math, 'random').mockImplementation(seededRandom(7));
		const handTime = handedFrameTimes();
		window.requestAnimationFrame = (callback) =>
			requestFrameOwn.call(window, (time) => {
				callback(handTime(time));
				frames++;
				canvases.forEach(readIfDrawn);
			});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		handles.splice(0).forEach((handle) => handle.dispose());
		window.requestAnimationFrame = requestFrameOwn;
		canvases.splice(0).forEach((canvas) => canvas.remove());
		removeSpeakers();
		iframes.splice(0).forEach((frame) => frame.remove());
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	});

	// Registered after the afterEach above, so the clock restores the wrapper first and that afterEach then leaves the page's own function.
	useFakeFrameClock((made) => (clock = made));

	/** Keeps the canvas's picture if a frame drew it just now; a canvas whose figure has not drawn this frame holds nothing. */
	function readIfDrawn(canvas: HTMLCanvasElement): void {
		const pixels = readPixels(canvas);
		if (!coversSomething(pixels)) return;
		const picture = { width: canvas.width, height: canvas.height, pixels };
		shown.set(canvas, picture);
		if (firstFrameWaited?.canvas === canvas) firstFrameWaited.picture ??= picture;
		const early = shownEarly.get(canvas) ?? [];
		if (early.length < earlyFrames) shownEarly.set(canvas, [...early, picture]);
	}

	/** Hands the frames back to the page's clock, for a test that watches what a figure that ended draws. */
	function useThePagesFrames(): void {
		clock?.restore();
		clock = undefined;
	}

	/** Moves the stepped clock on by one frame and keeps what each canvas drew in it. */
	function step(): void {
		clock!.advance(steppedFrameMilliseconds);
		frames++;
		canvases.forEach(readIfDrawn);
	}

	async function mountFigure(bytes: Uint8Array = buildConformantVrm()): Promise<{ canvas: HTMLCanvasElement; handle: FigureHandle }> {
		const canvas = appendWatchCanvas();
		canvases.push(canvas);
		const handle = await mount(canvas, bytes);
		// Each figure's loop starts once the viewport has reported its canvas, and holds one frame request.
		if (clock !== undefined) await vi.waitFor(() => expect(clock!.pending).toBe(canvases.length), { timeout: 5000 });
		// The figure draws once before `mount` returns; the buffer still holds that first frame in the task that drew it.
		readIfDrawn(canvas);
		handles.push(handle);
		return { canvas, handle };
	}

	/** The features as the latest frame of `canvas` shows them, after stepping until the figure has drawn after `afterFrame`. */
	async function featuresAfter(canvas: HTMLCanvasElement, afterFrame: number): Promise<Record<FaceFeature, Spot[]>> {
		while (frames <= afterFrame) step();
		const { pixels, width, height } = shown.get(canvas)!;
		return spotsOf(pixels, width, height);
	}

	/** The nose as the latest frame of `canvas` shows it, once the figure has drawn after `afterFrame`. */
	async function noseAfter(canvas: HTMLCanvasElement, afterFrame: number): Promise<Spot> {
		const nose = centreOf((await featuresAfter(canvas, afterFrame)).nose);
		if (nose.count === 0) throw new Error('the nose is not on the canvas');
		return nose;
	}

	/** The nose after stepping until `reached` holds for it, or until `mostSteps` steps have passed; a nose that never reached it is what the caller's expectation then reports. */
	async function noseUntil(canvas: HTMLCanvasElement, reached: (nose: Spot) => boolean, steps = mostSteps): Promise<Spot> {
		let nose = await noseAfter(canvas, frames + stepsPerRead - 1);
		for (let taken = stepsPerRead; taken < steps && !reached(nose); taken += stepsPerRead) nose = await noseAfter(canvas, frames + stepsPerRead - 1);
		return nose;
	}

	/** The arms as the latest frame of `canvas` shows them. */
	async function armsNow(canvas: HTMLCanvasElement): Promise<Spot[]> {
		return (await featuresAfter(canvas, frames + 2)).arm;
	}

	/** The arms hang at the figure's sides below the nose: on both sides of it, their middle below it, and their pixels running down far enough. */
	function expectArmsLowered(arms: Spot[], nose: Spot): void {
		const lowest = Math.max(...arms.map((spot) => spot.y));
		const highest = Math.min(...arms.map((spot) => spot.y));
		expect(arms.length).toBeGreaterThan(0);
		expect(arms.some((spot) => spot.x < nose.x)).toBe(true);
		expect(arms.some((spot) => spot.x > nose.x)).toBe(true);
		expect(centreOf(arms).y).toBeGreaterThan(nose.y);
		expect(lowest - highest).toBeGreaterThan(armHangPixels);
	}

	it.each([
		['the synthetic figure', undefined],
		['a figure without shoulder bones', (json: Record<string, any>) => {
			delete json.extensions.VRMC_vrm.humanoid.humanBones.leftShoulder;
			delete json.extensions.VRMC_vrm.humanoid.humanBones.rightShoulder;
		}],
		['a figure without spring bones', (json: Record<string, any>) => {
			delete json.extensions.VRMC_springBone;
			json.extensionsUsed = json.extensionsUsed.filter((extension: string) => extension !== 'VRMC_springBone');
		}]
	])('hangs the arms lowered beside the body on %s', async (_, change) => {
		const bytes = change === undefined ? buildConformantVrm() : buildVrmGlbWithImages([buildFigureTexturePng()], change);
		const { canvas } = await mountFigure(bytes);
		const nose = await noseNow(canvas);

		expectArmsLowered(await armsNow(canvas), nose);
	});

	it('holds the arms down under reduced motion from the first frame', async () => {
		await emulateReducedMotion();
		const { canvas } = await mountFigure();
		const nose = await noseNow(canvas);

		expectArmsLowered(await armsNow(canvas), nose);
	});

	it('raises the arm to the chin on think(true) under reduced motion, with the nose still in view', async () => {
		await emulateReducedMotion();
		drawNear(chinPoseShare);
		const { canvas, handle } = await mountFigure();
		const resting = await featuresAfter(canvas, frames + 2);
		const mouthDepth = mouthDepthBelowNose(resting);
		handle.think(true);
		const thinking = await featuresAfter(canvas, frames + 2);
		const nose = centreOf(thinking.nose);
		const mouthBottom = nose.y + mouthDepth;
		const eyeSpan = Math.max(...thinking.eye.map((spot) => spot.x)) - Math.min(...thinking.eye.map((spot) => spot.x));
		const handTop = thinking.arm.filter((spot) => spot.y <= armTop(thinking) + mouthDepth);

		expect(armTop(thinking)).toBeLessThan(armTop(resting) - raisedPixels);
		expect(armTop(thinking)).toBeLessThan(mouthBottom + chinReachPixels);
		expect(nose.count).toBeGreaterThan(centreOf(resting.nose).count / 2);
		expect(handTop.every((spot) => spot.x < nose.x) || handTop.every((spot) => spot.x > nose.x)).toBe(true);
		expect(Math.abs(centreOf(handTop).x - nose.x)).toBeLessThan(besideFaceEyeSpans * eyeSpan);
	});

	it('draws the sleeves in their first frames where they rest after settling, under reduced motion', async () => {
		await emulateReducedMotion();
		const { canvas } = await mountFigure();
		while ((shownEarly.get(canvas)?.length ?? 0) < earlyFrames) step();
		const early = shownEarly.get(canvas)!.map(({ pixels, width, height }) => spotsOf(pixels, width, height).sleeve);
		const settled = (await featuresAfter(canvas, frames + settlingFrames)).sleeve;

		expect(settled.length).toBeGreaterThan(0);
		early.forEach((sleeve) => expect(sleeve).toEqual(settled));
	});

	async function noseNow(canvas: HTMLCanvasElement): Promise<Spot> {
		return noseAfter(canvas, frames + 2);
	}

	/** The nose's height in each of the next `count` pictures `canvas` shows, read in turn. */
	async function noseTrace(canvas: HTMLCanvasElement, count: number): Promise<number[]> {
		const trace: number[] = [];
		for (let sample = 0; sample < count; sample++) trace.push((await noseNow(canvas)).y);
		return trace;
	}

	/** A speaker whose centre lies on the canvas's centre, so the gaze rests straight ahead and what moves the nose is the nod. */
	function speakerOnCentre(canvas: HTMLCanvasElement): HTMLElement {
		const box = canvas.getBoundingClientRect();
		return speakerAt(box.left + box.width / 2 - 10, box.top + box.height / 2 - 10);
	}

	/** The nose in the first picture `canvas` shows after `act` ran, which is the frame the figure draws next. */
	async function firstFrameAfter(canvas: HTMLCanvasElement, act: () => void): Promise<Spot> {
		const awaited: { canvas: HTMLCanvasElement; picture?: Picture } = { canvas };
		firstFrameWaited = awaited;
		act();
		step();
		expect(awaited.picture).toBeDefined();
		const { pixels, width, height } = awaited.picture!;
		return centreOf(spotsOf(pixels, width, height).nose);
	}

	it('turns toward the side and up on think(true) and comes back on think(false)', async () => {
		drawNear(chinPoseShare);
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);

		handle.think(true);
		const thinking = await noseUntil(canvas, (nose) => nose.x < resting.x - turnedPixels.side && nose.y < resting.y - turnedPixels.up);
		expect(thinking.x).toBeLessThan(resting.x - turnedPixels.side);
		expect(thinking.y).toBeLessThan(resting.y - turnedPixels.up);

		handle.think(false);
		expectNear(await noseUntil(canvas, (nose) => isNear(nose, resting)), resting);
	});

	it('shows the thinking look at the next frame under reduced motion, and leaves it at the next frame', async () => {
		await emulateReducedMotion();
		drawNear(chinPoseShare);
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);

		handle.think(true);
		const thinking = await noseNow(canvas);
		handle.think(true);
		const held = await noseNow(canvas);
		handle.think(false);
		const left = await noseNow(canvas);

		expect(thinking.x).toBeLessThan(resting.x - turnedPixels.side);
		expect(thinking.y).toBeLessThan(resting.y - turnedPixels.up);
		expect(held).toEqual(thinking);
		expect(left).toEqual(resting);
	});

	it('turns a figure that has no neck and no chest as well', async () => {
		await emulateReducedMotion();
		const bytes = buildVrmGlbWithImages([buildFigureTexturePng()], (json) => {
			delete json.extensions.VRMC_vrm.humanoid.humanBones.neck;
			delete json.extensions.VRMC_vrm.humanoid.humanBones.chest;
		});
		drawNear(chinPoseShare);
		const { canvas, handle } = await mountFigure(bytes);
		const resting = await noseNow(canvas);

		handle.think(true);
		const thinking = await noseNow(canvas);

		expect(handle.signal).toBe(figureSignal.drawn);
		expect(thinking.x).toBeLessThan(resting.x - turnedPixels.side);
	});

	/** Far enough to either side of the canvas that the gaze is at its full reach. */
	const farLeft = -5000;
	const farRight = 5000;
	const level = 100;

	it.each([
		['left', farLeft, -1 as const],
		['right', farRight, 1 as const]
	])('turns the nose toward a speaker on the %s, and back when nobody speaks', async (_, x, side) => {
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);

		handle.listen(speakerAt(x, level));
		expectTurnedTo(await noseUntil(canvas, (nose) => (nose.x - resting.x) * side > turnedPixels.side), resting, side);

		handle.listen(null);
		expectNear(await noseUntil(canvas, (nose) => isNear(nose, resting)), resting);
	});

	it('keeps looking at the old speaker for a moment after another is listened to, then turns to the new one', async () => {
		// Numbers near the top of the source give the longest reaction, 0.7 s.
		drawNear(0.999);
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		handle.listen(speakerAt(farLeft, level));
		await noseUntil(canvas, (nose) => nose.x < resting.x - turnedPixels.side);
		const settled = await noseAfter(canvas, frames + settlingFrames);

		handle.listen(speakerAt(farRight, level));
		const waiting = await noseAfter(canvas, frames + settlingFrames / 2);

		expect(Math.abs(waiting.x - settled.x)).toBeLessThan(backPixels);
		expectTurnedTo(await noseUntil(canvas, (nose) => nose.x > resting.x + turnedPixels.side), resting, 1);
	});

	it('follows an element that moves, with no call', async () => {
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		const speaker = speakerAt(farLeft, level);
		handle.listen(speaker);
		expectTurnedTo(await noseUntil(canvas, (nose) => nose.x < resting.x - turnedPixels.side), resting, -1);

		speaker.style.left = `${farRight}px`;

		expectTurnedTo(await noseUntil(canvas, (nose) => nose.x > resting.x + turnedPixels.side), resting, 1);
	});

	it('turns toward a speaker above and looks up at the next frame under reduced motion', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);

		handle.listen(speakerAt(canvas.getBoundingClientRect().left, -5000));
		const listening = await noseNow(canvas);

		expect(listening.y).toBeLessThan(resting.y - turnedPixels.up);
	});

	it('turns at the first frame after the call under reduced motion, follows a moved speaker at its first frame, and a repeated call changes nothing', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		const speaker = speakerAt(farLeft, level);

		const listening = await firstFrameAfter(canvas, () => handle.listen(speaker));
		const moved = await firstFrameAfter(canvas, () => (speaker.style.left = `${farRight}px`));
		handle.listen(speaker);
		const repeated = await noseNow(canvas);

		expect(listening.x).toBeLessThan(resting.x - turnedPixels.side);
		expect(moved.x).toBeGreaterThan(resting.x + turnedPixels.side);
		expect(repeated).toEqual(moved);
	});

	it('counts a detached element and one of another document as nobody, and follows each once it returns', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		const detached = speakerAt(farLeft, level, false);
		const foreign = document.implementation.createHTMLDocument('another').createElement('div');
		foreign.style.cssText = `position: fixed; left: ${farRight}px; top: ${level}px; width: 20px; height: 20px`;
		foreign.ownerDocument.body.append(foreign);
		trackSpeaker(foreign);

		handle.listen(detached);
		expect(await noseNow(canvas)).toEqual(resting);
		document.body.append(detached);
		expect((await noseNow(canvas)).x).toBeLessThan(resting.x - turnedPixels.side);
		detached.remove();
		expect(await noseNow(canvas)).toEqual(resting);

		handle.listen(foreign);
		expect(await noseNow(canvas)).toEqual(resting);
		document.body.append(foreign);
		expect((await noseNow(canvas)).x).toBeGreaterThan(resting.x + turnedPixels.side);
	});

	/** A speaker at the far left, and the two means of taking its box away and giving it back: its own `display`, or that of an ancestor it sits in. */
	const boxlessSpeakers = [
		['display: none', () => {
			const speaker = speakerAt(farLeft, level);
			return { speaker, hide: () => { speaker.style.display = 'none'; }, show: () => { speaker.style.display = ''; } };
		}],
		['a hidden ancestor', () => {
			const speaker = speakerAt(farLeft, level);
			const ancestor = document.createElement('section');
			document.body.append(ancestor);
			ancestor.append(speaker);
			trackSpeaker(ancestor);
			return { speaker, hide: () => { ancestor.style.display = 'none'; }, show: () => { ancestor.style.display = ''; } };
		}]
	] as const;
	const motions = [
		['normal motion', false],
		['reduced motion', true]
	] as const;

	/** The nose once `act` took effect: in the first picture after it under reduced motion, a second of frames after it otherwise. */
	async function noseAfterChange(canvas: HTMLCanvasElement, reduced: boolean, act: () => void): Promise<Spot> {
		if (reduced) return firstFrameAfter(canvas, act);
		act();
		return noseAfter(canvas, frames + settlingFrames);
	}

	function expectTurnedTo(nose: Spot, resting: Spot, side: -1 | 1): void {
		expect((nose.x - resting.x) * side).toBeGreaterThan(turnedPixels.side);
	}

	function isNear(nose: Spot, expected: Spot): boolean {
		return Math.abs(nose.x - expected.x) < backPixels && Math.abs(nose.y - expected.y) < backPixels;
	}

	function expectNear(nose: Spot, expected: Spot): void {
		expect(Math.abs(nose.x - expected.x)).toBeLessThan(backPixels);
		expect(Math.abs(nose.y - expected.y)).toBeLessThan(backPixels);
	}

	/** The nose back at `expected` once `act` took effect: in the first picture after it under reduced motion, otherwise in a picture within `glanceHoldMilliseconds`, since an idle glance that the figure holds then turns the head aside for a moment. */
	async function expectNoseBackAfterChange(canvas: HTMLCanvasElement, reduced: boolean, act: () => void, expected: Spot): Promise<void> {
		const nose = await noseAfterChange(canvas, reduced, act);
		if (reduced) return expectNear(nose, expected);
		expectNear(await noseUntil(canvas, (current) => isNear(current, expected), Math.ceil(glanceHoldMilliseconds / steppedFrameMilliseconds)), expected);
	}

	describe.each(boxlessSpeakers)('a speaker made boxless by %s', (_, makeSpeaker) => {
		it.each(motions)('counts it as nobody and follows it once it has a box, with no call, in %s', async (__, reduced) => {
			if (reduced) await emulateReducedMotion();
			const { canvas, handle } = await mountFigure();
			const resting = await noseNow(canvas);
			const { speaker, hide, show } = makeSpeaker();
			hide();

			await expectNoseBackAfterChange(canvas, reduced, () => handle.listen(speaker), resting);
			expectTurnedTo(await noseAfterChange(canvas, reduced, show), resting, -1);
		});

		it.each(motions)('lets a figure that listens go idle when the box goes, in %s', async (__, reduced) => {
			if (reduced) await emulateReducedMotion();
			const { canvas, handle } = await mountFigure();
			const resting = await noseNow(canvas);
			const { speaker, hide, show } = makeSpeaker();
			expectTurnedTo(await noseAfterChange(canvas, reduced, () => handle.listen(speaker)), resting, -1);

			await expectNoseBackAfterChange(canvas, reduced, hide, resting);
			expectTurnedTo(await noseAfterChange(canvas, reduced, show), resting, -1);
		});

		it.each(motions)('turns to a speaker with a box that replaces a boxless one through listen, in %s', async (__, reduced) => {
			if (reduced) await emulateReducedMotion();
			const { canvas, handle } = await mountFigure();
			const resting = await noseNow(canvas);
			const { speaker, hide } = makeSpeaker();
			hide();
			const boxed = speakerAt(farRight, level);

			await expectNoseBackAfterChange(canvas, reduced, () => handle.listen(speaker), resting);
			expectTurnedTo(await noseAfterChange(canvas, reduced, () => handle.listen(boxed)), resting, 1);
		});

		it.each(motions)('keeps the thinking look over a boxless speaker, goes idle when the thinking ends, and turns to it once the box is back, in %s', async (__, reduced) => {
			if (reduced) await emulateReducedMotion();
			drawNear(chinPoseShare);
			const { canvas, handle } = await mountFigure();
			const resting = await noseNow(canvas);
			const { speaker, hide, show } = makeSpeaker();
			const thinking = await noseAfterChange(canvas, reduced, () => handle.think(true));
			expectTurnedTo(thinking, resting, -1);

			expectNear(await noseAfterChange(canvas, reduced, () => { hide(); handle.listen(speaker); }), thinking);
			await expectNoseBackAfterChange(canvas, reduced, () => handle.think(false), resting);
			expectTurnedTo(await noseAfterChange(canvas, reduced, show), resting, -1);
		});
	});

	describe.each(motions)('an element that has a box, in %s', (_, reduced) => {
		it.each([
			['visibility hidden', 'visibility: hidden'],
			['no width', 'width: 0'],
			['no height', 'height: 0'],
			['one pixel', 'width: 1px; height: 1px']
		])('is a speaker with %s', async (__, style) => {
			if (reduced) await emulateReducedMotion();
			const { canvas, handle } = await mountFigure();
			const resting = await noseNow(canvas);
			const speaker = speakerAt(farLeft, level);
			speaker.style.cssText += `; ${style}`;

			expectTurnedTo(await noseAfterChange(canvas, reduced, () => handle.listen(speaker)), resting, -1);
		});
	});

	it.each([
		['across', new DOMRect(Number.NaN, 0, 200, 250)],
		['down', new DOMRect(0, Number.POSITIVE_INFINITY, 200, 250)]
	])('counts a speaker as nobody while the canvas gives no finite %s, and follows it once the canvas does', async (_, canvasRectangle) => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		const rectangle = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(canvasRectangle);

		handle.listen(speakerAt(farLeft, level));
		expect(await noseNow(canvas)).toEqual(resting);
		rectangle.mockRestore();

		expect((await noseNow(canvas)).x).toBeLessThan(resting.x - turnedPixels.side);
	});

	it('follows an element made by an iframe once it is moved into the canvas\'s document, with no call', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		const frame = document.createElement('iframe');
		document.body.append(frame);
		iframes.push(frame);
		const foreign = frame.contentDocument!.createElement('div');
		foreign.style.cssText = `position: fixed; left: ${farLeft}px; top: ${level}px; width: 20px; height: 20px`;
		frame.contentDocument!.body.append(foreign);
		trackSpeaker(foreign);

		expect(foreign).not.toBeInstanceOf(Element);
		handle.listen(foreign);
		expect(await noseNow(canvas)).toEqual(resting);
		document.body.append(foreign);

		expect((await noseNow(canvas)).x).toBeLessThan(resting.x - turnedPixels.side);
	});

	it('shows the thinking look over a speaker, and the speaker once the thinking ends', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);
		handle.think(true);
		const thinking = await noseNow(canvas);

		handle.listen(speakerAt(farRight, level));
		const whileThinking = await noseNow(canvas);
		handle.think(false);
		const after = await noseNow(canvas);

		expect(whileThinking).toEqual(thinking);
		expect(after.x).toBeGreaterThan(resting.x + turnedPixels.side);
	});

	it('turns a figure that has no neck and no chest toward a speaker as well', async () => {
		await emulateReducedMotion();
		const bytes = buildVrmGlbWithImages([buildFigureTexturePng()], (json) => {
			delete json.extensions.VRMC_vrm.humanoid.humanBones.neck;
			delete json.extensions.VRMC_vrm.humanoid.humanBones.chest;
		});
		const { canvas, handle } = await mountFigure(bytes);
		const resting = await noseNow(canvas);

		handle.listen(speakerAt(farLeft, level));

		expect((await noseNow(canvas)).x).toBeLessThan(resting.x - turnedPixels.side);
	});

	it.each([
		['undefined', undefined],
		['a string', 'speaker'],
		['a plain object', { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) }],
		['the document', document],
		['a proxy that throws when judged', new Proxy({}, { getPrototypeOf: () => { throw new Error('refused'); } })],
		['a proxy of an element, whose reads are refused', new Proxy(document.createElement('div'), {})],
		['an object that only inherits from Element', Object.create(Element.prototype)],
		['a plain object that reports being a connected element of the document', { nodeType: 1, isConnected: true, ownerDocument: document, getBoundingClientRect: () => ({ left: -5000, top: 100, width: 20, height: 20 }) }],
		['a plain object that reports an empty rectangle', { nodeType: 1, isConnected: true, ownerDocument: document, getBoundingClientRect: () => ({}) }]
	])('throws nothing for %s, counts it as nobody and goes on drawing', async (_, speaker) => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseNow(canvas);

		expect(() => handle.listen(speaker as Element)).not.toThrow();

		expect(await noseNow(canvas)).toEqual(resting);
		expect(handle.signal).toBe(figureSignal.drawn);
	});

	it.each([
		[figureSignal.refused, new Uint8Array([1, 2, 3])],
		[figureSignal.lost, undefined]
	])('does nothing on a figure that ended with %s when told of a speaker', async (ending, bytes) => {
		useThePagesFrames();
		const { canvas, handle } = await mountFigure(bytes);
		if (ending === figureSignal.lost) {
			await vi.waitFor(() => expect(shown.get(canvas)).toBeDefined());
			canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
			await vi.waitFor(() => expect(handle.signal).toBe(figureSignal.lost));
		}
		const framesAtEnd = frames;

		expect(() => handle.listen(speakerAt(farLeft, level))).not.toThrow();
		expect(() => handle.listen(null)).not.toThrow();
		await nextFrame();
		await nextFrame();

		expect(handle.signal).toBe(ending);
		expect(frames).toBe(framesAtEnd);
	});

	it('moves only the figure it was called on when two figures are drawn', async () => {
		await emulateReducedMotion();
		drawNear(chinPoseShare);
		const first = await mountFigure();
		const second = await mountFigure();
		const firstResting = await noseNow(first.canvas);
		const secondResting = await noseNow(second.canvas);

		first.handle.think(true);
		const firstThinking = await noseNow(first.canvas);
		const secondAfter = await noseNow(second.canvas);

		expect(firstThinking.x).toBeLessThan(firstResting.x - turnedPixels.side);
		expect(secondAfter).toEqual(secondResting);

		second.handle.think(true);
		first.handle.think(false);
		expect(await noseNow(first.canvas)).toEqual(firstResting);
		expect((await noseNow(second.canvas)).x).toBeLessThan(secondResting.x - turnedPixels.side);
	});

	it.each([
		[figureSignal.refused, new Uint8Array([1, 2, 3])],
		[figureSignal.lost, undefined]
	])('does nothing on a figure that ended with %s and throws nothing', async (ending, bytes) => {
		useThePagesFrames();
		const { canvas, handle } = await mountFigure(bytes);
		if (ending === figureSignal.lost) {
			await vi.waitFor(() => expect(shown.get(canvas)).toBeDefined());
			canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
			await vi.waitFor(() => expect(handle.signal).toBe(figureSignal.lost));
		}
		const framesAtEnd = frames;

		expect(() => handle.think(true)).not.toThrow();
		expect(() => handle.think(false)).not.toThrow();
		await nextFrame();
		await nextFrame();

		expect(handle.signal).toBe(ending);
		expect(frames).toBe(framesAtEnd);
	});

	it('nods while a speaker is set: the nose dips and comes back within a nod', async () => {
		drawNear(middleShare);
		const { canvas, handle } = await mountFigure();
		const noseAfterStep = () => centreOf(featuresOfStep(clock!, canvas).nose).y;
		const resting = noseAfterStep();
		handle.listen(speakerOnCentre(canvas));
		const trace = Array.from({ length: nodTraceSteps }, noseAfterStep);

		const peak = trace.indexOf(Math.max(...trace));
		expect(trace[peak]! - resting).toBeGreaterThanOrEqual(nodPixels);
		expect(trace[peak]! - Math.min(...trace.slice(peak, peak + nodReturnSteps))).toBeGreaterThanOrEqual(nodPixels);
	});

	it('keeps a frame timestamp that precedes the last clock read from counting as slow time', async () => {
		const stepMilliseconds = 20;
		const lagMilliseconds = 100;
		const signals: FigureSignal[] = [];
		const stepped = window.requestAnimationFrame;
		let frame = 0;
		// Every other frame reports a timestamp earlier than the figure's last one, as a page whose frame time trails its clock does.
		window.requestAnimationFrame = (callback) =>
			stepped.call(window, (time) => callback(++frame % 2 === 1 ? time - lagMilliseconds : time));
		const canvas = appendWatchCanvas();
		canvases.push(canvas);
		handles.push(await mount(canvas, buildConformantVrm(), { onSignal: (signal) => signals.push(signal) }));
		await vi.waitFor(() => expect(clock!.pending).toBe(1), { timeout: 5000 });

		for (let step = 0; step < frameWindowLength; step++) clock!.advance(stepMilliseconds);

		expect(signals).toEqual([figureSignal.drawn]);
	});

	it('does not nod under reduced motion, with no speaker or with one', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountFigure();
		const resting = await noseTrace(canvas, reducedTraceSamples);
		handle.listen(speakerOnCentre(canvas));
		const listening = await noseTrace(canvas, reducedTraceSamples);

		expect(Math.max(...resting) - Math.min(...resting)).toBeLessThan(0.5);
		expect(Math.max(...listening.slice(settledFromSample)) - Math.min(...listening.slice(settledFromSample))).toBeLessThan(0.5);
	});
});
