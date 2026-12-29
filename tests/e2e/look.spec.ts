import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { buildConformantVrm } from '../figureFixtures.js';
import { figureTexture } from '../glbBuilder.js';
import { useConsumer, type BuiltConsumer } from './build-consumer.js';
import { drawingTimeout, origin, scriptPolicy, serveLookPage } from './serve-consumer.js';

declare global {
	interface Window {
		lookConsumer: { preload(kind: 'figure' | 'video'): void; show(): void; showVideoFirst(): void };
	}
}

/** A name of three's that only the drawing code holds. */
const drawingCodeMark = 'WebGLRenderer';
/** The media type of an offer, which only video's browser package names. */
const videoCodeMark = 'application/sdp';
/** A canvas point the head covers, on its forehead: the middle of the width, three tenths of the height down. */
const headAcross = 0.5;
const headDown = 0.3;
/** How far the lit colour's channel ratios may lie from the texture's: lighting in linear space moves them, an untextured figure is far off. */
const hueTolerance = 0.15;

/** The RGBA of the pixel at `across` and `down`, fractions of the PNG's width and height, decoded in a page that has no policy. */
async function pixelAt(context: BrowserContext, png: Buffer, across: number, down: number): Promise<number[]> {
	const decoder = await context.newPage();
	const pixel = await decoder.evaluate(async ({ base64, across, down }) => {
		const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const drawing = canvas.getContext('2d')!;
		drawing.drawImage(bitmap, 0, 0);
		return Array.from(drawing.getImageData(Math.floor(bitmap.width * across), Math.floor(bitmap.height * down), 1, 1).data);
	}, { base64: png.toString('base64'), across, down });
	await decoder.close();
	return pixel;
}

/** Opens the served look consumer and waits until its script has run. */
async function openLookPage(page: Page, bundleDirectory: string) {
	const served = await serveLookPage(page, bundleDirectory, buildConformantVrm());
	const response = await page.goto(`${origin}/look.html`);
	expect(response?.headers()['content-security-policy']).toBe(scriptPolicy);
	await page.waitForFunction(() => window.lookConsumer !== undefined);
	return served;
}

test.describe('the packed look step in a browser under the script policy', () => {
	let consumer: BuiltConsumer;
	test.beforeAll(async () => {
		consumer = await useConsumer();
	});
	test.afterAll(() => consumer.remove());

	const holds = (mark: string) => (url: string) => readFileSync(join(consumer.bundleDirectory, new URL(url).pathname), 'utf8').includes(mark);
	const holdsDrawingCode = holds(drawingCodeMark);
	const holdsVideoCode = holds(videoCodeMark);

	test('a figure look at the page own path is drawn with its texture at the size the page gives the canvas, with no other origin asked', async ({ page, context }) => {
		const { pageErrors, requested } = await openLookPage(page, consumer.bundleDirectory);

		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="shown figure"]')).toBeAttached({ timeout: drawingTimeout });

		const size = await page.locator('#host > canvas').evaluate((canvas) => ({ width: canvas.getBoundingClientRect().width, height: canvas.getBoundingClientRect().height }));
		expect(size).toEqual({ width: 240, height: 300 });
		const [red, green, blue, alpha] = await pixelAt(context, await page.locator('#host > canvas').screenshot({ omitBackground: true }), headAcross, headDown);
		const [textureRed, textureGreen, textureBlue] = figureTexture.colour;
		expect(alpha).toBe(255);
		expect(Math.abs(green / red - textureGreen / textureRed)).toBeLessThan(hueTolerance);
		expect(Math.abs(blue / red - textureBlue / textureRed)).toBeLessThan(hueTolerance);
		const foreign = requested.map(({ url }) => url).filter((url) => !url.startsWith(`${origin}/`) && !url.startsWith(`blob:${origin}/`));
		expect(foreign).toEqual([]);
		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('the drawing code is requested only by preload, and show asks for no further script', async ({ page }) => {
		const { pageErrors, requested } = await openLookPage(page, consumer.bundleDirectory);
		await page.waitForLoadState('networkidle');
		const scripts = () => requested.filter(({ type }) => type === 'script').map(({ url }) => url);
		const ownScripts = scripts();
		expect(ownScripts.filter(holdsDrawingCode)).toEqual([]);

		const drawingCodeArrives = page.waitForEvent('requestfinished', (request) => request.resourceType() === 'script' && holdsDrawingCode(request.url()));
		await page.evaluate(() => window.lookConsumer.preload('figure'));
		await drawingCodeArrives;
		const withDrawingCode = scripts();

		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="shown figure"]')).toBeAttached({ timeout: drawingTimeout });

		expect(scripts()).toEqual(withDrawingCode);
		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('a figure look whose drawing code does not come ends as unloaded, with no canvas', async ({ page }) => {
		const { pageErrors } = await openLookPage(page, consumer.bundleDirectory);
		await page.waitForLoadState('networkidle');
		let aborted = 0;
		await page.route('**/*', async (route) => {
			if (route.request().resourceType() !== 'script') return route.fallback();
			aborted++;
			return route.abort();
		});

		await page.evaluate(() => window.lookConsumer.preload('figure'));
		await expect.poll(() => aborted).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="ended figure unloaded, none"]')).toBeAttached({ timeout: drawingTimeout });

		await expect(page.locator('#host > canvas')).toHaveCount(0);
		expect(pageErrors).toEqual([]);
	});

	test('a list with a figure alone loads nothing of the video package, which preload of a video look loads', async ({ page }) => {
		const { pageErrors, requested } = await openLookPage(page, consumer.bundleDirectory);
		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="shown figure"]')).toBeAttached({ timeout: drawingTimeout });
		const scripts = () => requested.filter(({ type }) => type === 'script').map(({ url }) => url);
		expect(scripts().filter(holdsVideoCode)).toEqual([]);

		const videoCodeArrives = page.waitForEvent('requestfinished', (request) => request.resourceType() === 'script' && holdsVideoCode(request.url()));
		await page.evaluate(() => window.lookConsumer.preload('video'));
		await videoCodeArrives;

		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('a video look whose route refuses ends as closed, and the figure behind it is shown', async ({ page }) => {
		const { pageErrors } = await openLookPage(page, consumer.bundleDirectory);
		await page.route(`${origin}/video`, (route) => route.fulfill({ status: 503, headers: { 'Content-Security-Policy': scriptPolicy } }));

		await page.evaluate(() => window.lookConsumer.showVideoFirst());

		// The refusal and the figure's first picture come in either order.
		const reports = async () => (await page.locator('#host').getAttribute('data-reports'))?.split(', ').sort();
		await expect.poll(reports, { timeout: drawingTimeout }).toEqual(['ended video closed', 'shown figure']);
		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('an app without the video package is shown the figure, and its video look ends as unloaded', async ({ page }) => {
		const { pageErrors } = await openLookPage(page, consumer.withoutVideoDirectory);

		await page.evaluate(() => window.lookConsumer.preload('video'));
		await page.evaluate(() => window.lookConsumer.showVideoFirst());

		await expect(page.locator('#host[data-reports="ended video unloaded, shown figure"]')).toBeAttached({ timeout: drawingTimeout });
		expect(pageErrors).toEqual([]);
	});
});
