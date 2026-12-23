import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cdp } from 'vitest/browser';
import { emulateReducedMotion, eyeSpan, readPixels, restorePageVisibility, sameFramingPixels, setPageVisibility, spotsOf } from '../tests/browserCanvas.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { appendWatchCanvas, eyeSpanMountedIn, eyeSpanNow, eyeSpansUntil, loopStarted, startFigureWatch, type FigureWatch, type WatchedFigure } from '../tests/figureWatch.js';
import { mount } from './draw.js';
import type { MountOptions } from './mountOptions.js';
import { figureFraming, type FigureFraming } from './framings.js';

const framingsWidestLast = [figureFraming.face, figureFraming.shoulders, figureFraming.upperBody, figureFraming.fullBody];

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

	/** Expects `span` to be that of the framing `framing`, as a figure mounted in it shows. */
	async function expectFramed(span: number, framing: FigureFraming): Promise<void> {
		expect(Math.abs(span - (await eyeSpanMountedIn(watch, framing)))).toBeLessThanOrEqual(sameFramingPixels);
	}

	/** Mounts a figure and waits for its loop to draw, so a call made next reaches a figure that is drawing. */
	async function mountDrawing(options?: MountOptions): Promise<WatchedFigure> {
		const figure = await watch.mountFigure(undefined, options);
		await loopStarted(figure.canvas);
		await watch.featuresNow(figure.canvas);
		return figure;
	}

	it('shows less of the figure and more of its face the narrower the framing the option names', async () => {
		const spans: number[] = [];
		for (const framing of framingsWidestLast) spans.push(await eyeSpanMountedIn(watch, framing));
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
			await expectFramed(await eyeSpanMountedIn(watch, framing), figureFraming.shoulders);
		}
	);

	it('is the shoulders framing when the options cannot be read', async () => {
		const options = {
			get framing(): FigureFraming {
				throw new Error('the option cannot be read');
			}
		};
		const { canvas } = await watch.mountFigure(undefined, options);
		await expectFramed(await eyeSpanNow(watch, canvas), figureFraming.shoulders);
	});

	it('eases to the framing a call names, through pictures between the two, and arrives', async () => {
		const wide = await eyeSpanMountedIn(watch, figureFraming.fullBody);
		const near = await eyeSpanMountedIn(watch, figureFraming.shoulders);
		const { canvas, handle } = await mountDrawing();
		await watch.takeOverFrames();
		handle.frame(figureFraming.fullBody);
		const spans = await eyeSpansUntil(watch, canvas, (span) => span <= wide + sameFramingPixels);
		expect(spans.some((span) => span < near - sameFramingPixels && span > wide + sameFramingPixels)).toBe(true);
		expect(Math.max(...spans)).toBeLessThanOrEqual(near + sameFramingPixels);
	});

	it('turns back toward the framing of a call made during a change, from the picture it is in', async () => {
		const wide = await eyeSpanMountedIn(watch, figureFraming.fullBody);
		const near = await eyeSpanMountedIn(watch, figureFraming.shoulders);
		const face = await eyeSpanMountedIn(watch, figureFraming.face);
		const { canvas, handle } = await mountDrawing();
		await watch.takeOverFrames();
		const halfway = (near + wide) / 2;
		handle.frame(figureFraming.fullBody);
		const underway = (await eyeSpansUntil(watch, canvas, (span) => span < halfway)).at(-1)!;
		handle.frame(figureFraming.face);
		const turned = (await eyeSpansUntil(watch, canvas, (span) => span > underway + sameFramingPixels)).at(-1)!;
		expect(turned).toBeLessThan((underway + face) / 2);
		await eyeSpansUntil(watch, canvas, (span) => span > near + sameFramingPixels);
	});

	it('cuts to the framing a call names under reduced motion', async () => {
		await emulateReducedMotion();
		const { canvas, handle } = await mountDrawing();
		handle.frame(figureFraming.fullBody);
		await expectFramed(await eyeSpanNow(watch, canvas), figureFraming.fullBody);
	});

	it.each([['a name that is no framing', 'closeUp'], ['an inherited name', 'constructor'], ['nothing', undefined]])(
		'keeps its framing for a call with %s and throws nothing',
		async (_, name) => {
			const { canvas, handle } = await mountDrawing({ framing: figureFraming.upperBody });
			expect(() => handle.frame(name as FigureFraming)).not.toThrow();
			await expectFramed(await eyeSpanNow(watch, canvas), figureFraming.upperBody);
		}
	);

	it('keeps a call made while the page is hidden and shows it, with no ease, in the first frame after the page is shown', async () => {
		const { canvas, handle } = await mountDrawing();
		setPageVisibility('hidden');
		handle.frame(figureFraming.fullBody);
		setPageVisibility('visible');
		await expectFramed(await eyeSpanNow(watch, canvas), figureFraming.fullBody);
	});
});
