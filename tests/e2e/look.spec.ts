import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { buildConformantVrm } from '../figureFixtures.js';
import { figureTexture } from '../glbBuilder.js';
import { useConsumer, type BuiltConsumer } from './build-consumer.js';
import { origin, recordPolicyViolations, scriptPolicy, serveConsumer } from './serve-consumer.js';

declare global {
	interface Window {
		lookConsumer: { preload(): void; show(): void };
	}
}

/** Mounting a figure takes longer than a plain page load, so the report is awaited with this bound. */
const drawingTimeout = 30_000;
/** A name of three's that only the drawing code holds. */
const drawingCodeMark = 'WebGLRenderer';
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

/** Opens the look consumer under the script policy and waits until its script has run; `requested` collects every request the page makes. */
async function openLookPage(page: Page, consumer: BuiltConsumer): Promise<{ pageErrors: string[]; requested: { url: string; type: string }[] }> {
	const pageErrors = await recordPolicyViolations(page);
	const requested: { url: string; type: string }[] = [];
	page.on('request', (request) => requested.push({ url: request.url(), type: request.resourceType() }));
	await serveConsumer(page, consumer.bundleDirectory, { '/figure.vrm': buildConformantVrm() });
	const response = await page.goto(`${origin}/look.html`);
	expect(response?.headers()['content-security-policy']).toBe(scriptPolicy);
	await page.waitForFunction(() => window.lookConsumer !== undefined);
	return { pageErrors, requested };
}

test.describe('the packed look step in a browser under the script policy', () => {
	let consumer: BuiltConsumer;
	test.beforeAll(async () => {
		consumer = await useConsumer();
	});
	test.afterAll(() => consumer.remove());

	const holdsDrawingCode = (url: string) => readFileSync(join(consumer.bundleDirectory, new URL(url).pathname), 'utf8').includes(drawingCodeMark);

	test('a figure look at the page own path is drawn with its texture at the size the page gives the canvas, with no other origin asked', async ({ page, context }) => {
		const { pageErrors, requested } = await openLookPage(page, consumer);

		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="shown"]')).toBeAttached({ timeout: drawingTimeout });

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
		const { pageErrors, requested } = await openLookPage(page, consumer);
		await page.waitForLoadState('networkidle');
		const scripts = () => requested.filter(({ type }) => type === 'script').map(({ url }) => url);
		const ownScripts = scripts();
		expect(ownScripts.filter(holdsDrawingCode)).toEqual([]);

		const drawingCodeArrives = page.waitForEvent('requestfinished', (request) => request.resourceType() === 'script' && holdsDrawingCode(request.url()));
		await page.evaluate(() => window.lookConsumer.preload());
		await drawingCodeArrives;
		const withDrawingCode = scripts();

		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="shown"]')).toBeAttached({ timeout: drawingTimeout });

		expect(scripts()).toEqual(withDrawingCode);
		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('a figure look whose drawing code does not come ends as unloaded, with no canvas', async ({ page }) => {
		const { pageErrors } = await openLookPage(page, consumer);
		await page.waitForLoadState('networkidle');
		let aborted = 0;
		await page.route('**/*', async (route) => {
			if (route.request().resourceType() !== 'script') return route.fallback();
			aborted++;
			return route.abort();
		});

		await page.evaluate(() => window.lookConsumer.preload());
		await expect.poll(() => aborted).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
		await page.evaluate(() => window.lookConsumer.show());
		await expect(page.locator('#host[data-reports="ended unloaded none"]')).toBeAttached({ timeout: drawingTimeout });

		await expect(page.locator('#host > canvas')).toHaveCount(0);
		expect(pageErrors).toEqual([]);
	});
});
