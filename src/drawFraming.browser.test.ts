import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { emulateReducedMotion, readPixels, restorePageVisibility, setPageVisibility, spotsOf, type FaceFeature, type Spot } from '../tests/browserCanvas.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { appendWatchCanvas, startFigureWatch, type FigureWatch, type WatchedFigure } from '../tests/figureWatch.js';
import { mount, type MountOptions } from './draw.js';
import { figureFraming, type FigureFraming } from './framings.js';

/** How many pixels the span between the outer edges of the eyes, at a canvas 200 wide, may differ between two pictures of one framing: the idle glance turns the head a little. */
const sameFramingPixels = 4;
/** The steps of 60 Hz watched after a change, enough seconds for it to arrive. */
const arrivalSteps = 8 * 60;
/** The figure's own seconds a framing may take to settle. */
const settleSeconds = 8;
/** How far the eye span may move between two pictures for a framing to count as arrived. */
const settledPixels = 1;
const framingsWidestLast = [figureFraming.face, figureFraming.shoulders, figureFraming.upperBody, figureFraming.fullBody];

/** The span between the outer edges of the eyes in a picture: the narrower the framing, the wider the span; a picture that shows no eye, or the one column of a lid still closing, has no span. */
function eyeSpan(features: Record<FaceFeature, Spot[]>): number | undefined {
	const columns = features.eye.map((spot) => spot.x);
	const span = Math.max(...columns) - Math.min(...columns);
	return span > sameFramingPixels ? span : undefined;
}

describe('a figure seen from its face to its whole body', () => {
	let watch: FigureWatch;

	beforeEach(() => {
		watch = startFigureWatch();
	});

	afterEach(async () => {
		watch.end();
		restorePageVisibility();
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	});

	/** The eye span of the picture a figure mounted in `framing` shows once it has stopped changing; a picture without both eyes (a blink) is skipped, and the wait counts the figure's own seconds. The figure ends and its canvas leaves the page, so the canvases a test mounts next stay in the viewport, where a figure draws. */
	async function spanMountedIn(framing?: unknown): Promise<number> {
		const { canvas, handle } = await watch.mountFigure(undefined, { framing: framing as FigureFraming });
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
	async function spanNow(canvas: HTMLCanvasElement): Promise<number> {
		for (;;) {
			const span = eyeSpan(await watch.featuresNow(canvas));
			if (span !== undefined) return span;
		}
	}

	/** The eye spans of the pictures the figure draws in steps of 60 Hz until one satisfies `arrived`; a picture without both eyes (a blink) is skipped, and a figure that does not arrive within `arrivalSteps` fails. */
	async function spansUntil(canvas: HTMLCanvasElement, arrived: (span: number) => boolean): Promise<number[]> {
		const spans: number[] = [];
		for (let step = 0; step < arrivalSteps; step++) {
			const features = await watch.featuresOfNextStep(canvas);
			const span = eyeSpan(features);
			if (span === undefined) continue;
			spans.push(span);
			if (arrived(spans.at(-1)!)) return spans;
		}
		throw new Error(`the eye span did not arrive within ${arrivalSteps} steps`);
	}

	/** Expects `span` to be that of the framing `framing`, as a figure mounted in it shows. */
	async function expectFramed(span: number, framing: FigureFraming): Promise<void> {
		expect(Math.abs(span - (await spanMountedIn(framing)))).toBeLessThanOrEqual(sameFramingPixels);
	}

	/** Mounts a figure and waits for its loop to draw, so a call made next reaches a figure that is drawing: the loop starts when the viewport observer reports the canvas in view, and an observer made after the figure's reports with it. */
	async function mountDrawing(options?: MountOptions): Promise<WatchedFigure> {
		const figure = await watch.mountFigure(undefined, options);
		await new Promise<void>((resolve) => {
			const observer = new IntersectionObserver((entries) => {
				if (entries.at(-1)?.isIntersecting !== true) return;
				observer.disconnect();
				resolve();
			});
			observer.observe(figure.canvas);
		});
		await watch.featuresNow(figure.canvas);
		return figure;
	}

	it('shows less of the figure and more of its face the narrower the framing the option names', async () => {
		const spans: number[] = [];
		for (const framing of framingsWidestLast) spans.push(await spanMountedIn(framing));
		expect(spans).toEqual([...spans].sort((first, second) => second - first));
		expect(new Set(spans.map((span) => Math.round(span / (2 * sameFramingPixels)))).size).toBe(spans.length);
	});

	it('draws the first frame in the framing the option names, with no ease', async () => {
		const canvas = appendWatchCanvas();
		const handle = await mount(canvas, buildConformantVrm(), { framing: figureFraming.fullBody });
		// The buffer still holds the first frame in the task that drew it.
		const first = eyeSpan(spotsOf(readPixels(canvas), canvas.width, canvas.height))!;
		handle.dispose();
		canvas.remove();
		await expectFramed(first, figureFraming.fullBody);
	});

	it.each([['no option', undefined], ['a name that is no framing', 'closeUp'], ['an inherited name', 'constructor'], ['a number', 3]])(
		'is the shoulders framing for %s',
		async (_, framing) => {
			await expectFramed(await spanMountedIn(framing), figureFraming.shoulders);
		}
	);

	it('is the shoulders framing when the options cannot be read', async () => {
		const options = {
			get framing(): FigureFraming {
				throw new Error('the option cannot be read');
			}
		};
		const { canvas } = await watch.mountFigure(undefined, options);
		await expectFramed(await spanNow(canvas), figureFraming.shoulders);
	});

	it('eases to the framing a call names, through pictures between the two, and arrives', async () => {
		const wide = await spanMountedIn(figureFraming.fullBody);
		const near = await spanMountedIn(figureFraming.shoulders);
		const { canvas, handle } = await mountDrawing();
		await watch.takeOverFrames();
		handle.frame(figureFraming.fullBody);
		const spans = await spansUntil(canvas, (span) => span <= wide + sameFramingPixels);
		expect(spans.some((span) => span < near - sameFramingPixels && span > wide + sameFramingPixels)).toBe(true);
		expect(Math.max(...spans)).toBeLessThanOrEqual(near + sameFramingPixels);
	});

	it('turns back toward the framing of a call made during a change, from the picture it is in', async () => {
		const wide = await spanMountedIn(figureFraming.fullBody);
		const near = await spanMountedIn(figureFraming.shoulders);
		const face = await spanMountedIn(figureFraming.face);
		const { canvas, handle } = await mountDrawing();
		await watch.takeOverFrames();
		const halfway = (near + wide) / 2;
		handle.frame(figureFraming.fullBody);
		const underway = (await spansUntil(canvas, (span) => span < halfway)).at(-1)!;
		handle.frame(figureFraming.face);
		const turned = (await spansUntil(canvas, (span) => span > underway + sameFramingPixels)).at(-1)!;
		expect(turned).toBeLessThan((underway + face) / 2);
		await spansUntil(canvas, (span) => span > near + sameFramingPixels);
	});

	it('cuts to the framing a call names under reduced motion', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountDrawing();
		handle.frame(figureFraming.fullBody);
		await expectFramed(await spanNow(canvas), figureFraming.fullBody);
	});

	it.each([['a name that is no framing', 'closeUp'], ['an inherited name', 'constructor'], ['nothing', undefined]])(
		'keeps its framing for a call with %s and throws nothing',
		async (_, name) => {
			const { canvas, handle } = await mountDrawing({ framing: figureFraming.upperBody });
			expect(() => handle.frame(name as FigureFraming)).not.toThrow();
			await expectFramed(await spanNow(canvas), figureFraming.upperBody);
		}
	);

	it('keeps a call made while the page is hidden and shows it, with no ease, in the first frame after the page is shown', async () => {
		const { canvas, handle } = await mountDrawing();
		setPageVisibility('hidden');
		handle.frame(figureFraming.fullBody);
		setPageVisibility('visible');
		await expectFramed(await spanNow(canvas), figureFraming.fullBody);
	});
});
