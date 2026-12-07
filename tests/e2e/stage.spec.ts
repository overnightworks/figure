import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { clipProfile } from '../../src/profile.js';
import { figureSignal } from '../../src/signals.js';
import { buildArmUpClip } from '../clipFixtures.js';
import { buildConformantVrm } from '../figureFixtures.js';
import { buildImagePng } from '../glbBuilder.js';
import { buildRoomGlb } from '../roomBuilder.js';
import { origin, recordPolicyViolations, scriptPolicy, serveConsumer } from './serve-consumer.js';

const stageConfig = fileURLToPath(new URL('../stage/vite.config.ts', import.meta.url));
/** Mounting two figures in a page takes longer than a plain page load, so the signals are awaited with this bound. */
const drawingTimeout = 30_000;
/** The pixels of a canvas a shown mood changes at least: the brows and the mouth lie well beyond it, a sleeve's spring or a blink does not reach it. */
const shownPixels = 300;
/** The pixels of the phone-wide canvas a raised arm changes at least: the arm lies well beyond it, the idle glance and a blink do not reach it; within `raisedArmArea` of a wider drawing the arm covers more. */
const wavedPixels = 3000;

/** The seconds a picked clip holds the arm up: longer than the figure's own wave and within what a clip may last, so the check passes it. */
const clipHoldSeconds = clipProfile.maxSeconds - 1;
/** The milliseconds between two pictures that must agree for a figure to count as still: longer than a blink (0.28 s under reduced motion, which the figure keeps), so no blink fills both and a picture in one never passes for the face at rest. */
const beyondABlinkMilliseconds = 500;
/** The milliseconds of frames between two readings of the head: short, so a drawing that runs slowly is read within the frames the frame-time guard allows it. */
const framesBetweenReadingsMilliseconds = 150;
/** The milliseconds after a wave at which the figure's own wave is over. */
const afterNeutralWaveMilliseconds = 4000;

interface BuiltStage {
	readonly bundleDirectory: string;
	remove(): void;
}

/** Builds the stage page from its source into a temporary directory, as the stage command builds it into its own `dist/`. */
async function buildStage(): Promise<BuiltStage> {
	const workDirectory = mkdtempSync(join(tmpdir(), 'figure-stage-'));
	const bundleDirectory = join(workDirectory, 'bundle');
	await build({ configFile: stageConfig, logLevel: 'warn', build: { outDir: bundleDirectory, emptyOutDir: true } });
	return { bundleDirectory, remove: () => rmSync(workDirectory, { recursive: true, force: true }) };
}

/** Opens the stage under the script policy and returns the page errors it collects; it does not wait for the drawings. */
async function openStage(page: Page, stage: BuiltStage): Promise<string[]> {
	const pageErrors = await recordPolicyViolations(page);
	await serveConsumer(page, stage.bundleDirectory, {});
	const response = await page.goto(`${origin}/`);
	expect(response?.headers()['content-security-policy']).toBe(scriptPolicy);
	return pageErrors;
}

async function expectTwoDrawings(page: Page): Promise<void> {
	await expect(page.locator('canvas[data-signal="drawn"]')).toHaveCount(2, { timeout: drawingTimeout });
}

/** Resolves on the first animation frame after the given milliseconds of wall-clock time, so frames have been drawn throughout the wait; the figure's own clock caps each step, so it may have advanced less. */
async function untilFramesHaveRunFor(page: Page, milliseconds: number): Promise<void> {
	await page.evaluate(
		(duration) =>
			new Promise<void>((resolve) => {
				const start = performance.now();
				const advance = (): void => (performance.now() - start >= duration ? resolve() : void requestAnimationFrame(advance));
				advance();
			}),
		milliseconds
	);
}

async function pickNotAFigure(page: Page): Promise<void> {
	await page.locator('#picker').setInputFiles({
		name: 'not-glb.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('plain text')
	});
}

/** The closing assertions of every test: no script-policy violation and no page error. */
async function expectNoViolations(page: Page, pageErrors: string[]): Promise<void> {
	expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
	expect(pageErrors).toEqual([]);
}

/** The part of a drawing that is bare at rest and a raised arm covers: the left quarter of its width down to three fifths of its height; the head's sway and a blink do not reach it. */
const raisedArmArea = { width: 0.25, height: 0.6 };

/** The part of a drawing the figure does not reach, so only a room changes it: the left quarter of its width, the top three fifths of its height. */
const roomArea = raisedArmArea;

/** The pixels of two screenshots that differ by more than a rounding of the colour, within the top left `area` of the drawing (all of it by default): counted in the page, which decodes the PNGs. */
async function differingPixels(page: Page, first: Buffer, second: Buffer, area = { width: 1, height: 1 }): Promise<number> {
	return page.evaluate(
		async ({ before, after, areaWidth, areaHeight }) => {
			const pixelsOf = async (base64: string) => {
				const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], { type: 'image/png' }));
				const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
				context.drawImage(bitmap, 0, 0);
				return context.getImageData(0, 0, bitmap.width, bitmap.height);
			};
			const [one, other] = [await pixelsOf(before), await pixelsOf(after)];
			let differing = 0;
			for (let row = 0; row < one.height * areaHeight; row++) {
				for (let column = 0; column < one.width * areaWidth; column++) {
					const offset = (row * one.width + column) * 4;
					if ([0, 1, 2].some((channel) => Math.abs(one.data[offset + channel]! - other.data[offset + channel]!) > 32)) differing++;
				}
			}
			return differing;
		},
		{ before: first.toString('base64'), after: second.toString('base64'), areaWidth: area.width, areaHeight: area.height }
	);
}

/** The rows of a drawing, from the top, that hold the head and no shoulder; the figure's lighting is not mirrored, so only the silhouette counts. */
const headRows = 0.55;

/** How far the drawn head lies right of the canvas's centre, in pixels: the mean column of the non-white pixels within the head's rows, counted in the page, which decodes the PNG. */
async function headOffset(page: Page, picture: Buffer): Promise<number> {
	return page.evaluate(
		async ({ encoded, rows }) => {
			const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))], { type: 'image/png' }));
			const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
			context.drawImage(bitmap, 0, 0);
			const pixels = context.getImageData(0, 0, bitmap.width, Math.floor(bitmap.height * rows));
			let columnSum = 0;
			let drawn = 0;
			for (let row = 0; row < pixels.height; row++) {
				for (let column = 0; column < pixels.width; column++) {
					const offset = (row * pixels.width + column) * 4;
					if ([0, 1, 2].some((channel) => pixels.data[offset + channel]! < 240)) {
						columnSum += column;
						drawn++;
					}
				}
			}
			return columnSum / drawn - bitmap.width / 2;
		},
		{ encoded: picture.toString('base64'), rows: headRows }
	);
}

test.describe('the demo stage under the script policy', () => {
	let stage: BuiltStage;
	test.beforeAll(async () => {
		stage = await buildStage();
	});
	test.afterAll(() => stage.remove());

	test('mounts the synthetic figure at 390 and 1280 px, and the policy is never violated', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		await expect(page.locator('canvas').nth(0)).toHaveCSS('width', '390px');
		await expect(page.locator('canvas').nth(1)).toHaveCSS('width', '1280px');
		await expectNoViolations(page, pageErrors);
	});

	test('the think control reports the fact to both figures, which stay drawn', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);

		await page.getByRole('button', { name: 'think' }).click();
		await expect(page.getByRole('button', { name: 'think' })).toHaveAttribute('aria-pressed', 'true');
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('the wave control plays the wave on the figures with no request, and they stay drawn', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const requests: string[] = [];
		page.on('request', (request) => requests.push(request.url()));
		const figure = page.locator('canvas').nth(0);
		const resting = await figure.screenshot();

		await page.getByRole('button', { name: 'wave', exact: true }).click();
		await expect.poll(async () => differingPixels(page, resting, await figure.screenshot()), { timeout: drawingTimeout }).toBeGreaterThan(wavedPixels);
		expect(requests).toEqual([]);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('a picked clip replaces the wave on both drawings with no request, and the figures stay drawn', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const requests: string[] = [];
		page.on('request', (request) => requests.push(request.url()));
		const previousCanvas = await page.locator('canvas').nth(0).elementHandle();

		await page.locator('#clip-picker').setInputFiles({ name: 'hold.vrma', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildArmUpClip(clipHoldSeconds)) });
		await expect.poll(() => previousCanvas!.evaluate((canvas) => canvas.isConnected), { timeout: drawingTimeout }).toBe(false);
		await expectTwoDrawings(page);
		const figures = [page.locator('canvas').nth(0), page.locator('canvas').nth(1)];
		const resting = await Promise.all(figures.map((figure) => figure.screenshot()));

		// A wave made before the clip has parsed is the neutral one, which is over by the time the picked clip still holds the arm up; waves are made until the clip plays.
		await expect
			.poll(
				async () => {
					await page.getByRole('button', { name: 'wave', exact: true }).click();
					await untilFramesHaveRunFor(page, afterNeutralWaveMilliseconds);
					const waved = await Promise.all(figures.map((figure, index) => figure.screenshot().then((shown) => differingPixels(page, resting[index]!, shown, raisedArmArea))));
					return Math.min(...waved);
				},
				{ timeout: drawingTimeout, intervals: [0] }
			)
			.toBeGreaterThan(wavedPixels);
		expect(requests).toEqual([]);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('the room control shows a room behind the first figure and removes it, a picked room replaces it, and a picked file that is no room leaves the plain stage', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const requests: string[] = [];
		page.on('request', (request) => requests.push(request.url()));
		const figure = page.locator('canvas').nth(0);
		const plain = await figure.screenshot();
		const roomButton = page.getByRole('button', { name: 'room', exact: true });
		const roomDiffers = (shown: Buffer, expected: 'a room' | 'none') =>
			differingPixels(page, plain, shown, roomArea).then((differing) => (expected === 'a room' ? differing > wavedPixels : differing < shownPixels));

		await roomButton.click();
		await expect.poll(async () => roomDiffers(await figure.screenshot(), 'a room'), { timeout: drawingTimeout }).toBe(true);
		const synthetic = await figure.screenshot();
		await roomButton.click();
		await expect.poll(async () => roomDiffers(await figure.screenshot(), 'none'), { timeout: drawingTimeout }).toBe(true);
		await roomButton.click();
		await expect.poll(async () => roomDiffers(await figure.screenshot(), 'a room'), { timeout: drawingTimeout }).toBe(true);

		const green = buildRoomGlb({ look: 'textured', images: [buildImagePng(4, 2, [30, 200, 40, 255])] });
		await page.locator('#room-picker').setInputFiles({ name: 'green.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(green) });
		await expect.poll(async () => differingPixels(page, synthetic, await figure.screenshot(), roomArea), { timeout: drawingTimeout }).toBeGreaterThan(wavedPixels);
		await page.locator('#room-picker').setInputFiles({ name: 'not-glb.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text') });
		await expect.poll(async () => roomDiffers(await figure.screenshot(), 'none'), { timeout: drawingTimeout }).toBe(true);

		expect(requests).toEqual([]);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('each drawing lies at the page centre, so the left and right speakers turn its head equally far, mirrored', async ({ page }) => {
		await page.setViewportSize({ width: 1600, height: 900 });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		for (const index of [0, 1]) {
			const figure = page.locator('canvas').nth(index);
			const box = (await figure.boundingBox())!;
			expect(box.x + box.width / 2).toBeCloseTo(1600 / 2, 0);
			// The head turns over a few frames after the choice, and the 1280 px drawing runs slower than the frame-time guard allows on a machine without a GPU: the guard then ends the loop, so a drawing that ended slow is mounted again, which draws it with the speaker it is told. The offset is read again until the head has turned the chosen way and two readings agree exactly: the sleeves' spring bones keep swinging for a while after the turn, under the reduced motion that rests the figure's own motion, so readings that agree to a pixel still drift by part of one.
			const headLookingAt = async (choice: string, turned: (offset: number) => boolean) => {
				await page.getByLabel(choice, { exact: true }).check();
				let offset = Number.NaN;
				await expect
					.poll(
						async () => {
							if ((await figure.getAttribute('data-signal')) === figureSignal.slow) await page.locator('section').nth(index).getByRole('button', { name: 'mount again' }).click();
							await untilFramesHaveRunFor(page, framesBetweenReadingsMilliseconds);
							const earlier = offset;
							offset = await headOffset(page, await figure.screenshot());
							return turned(offset) && offset === earlier;
						},
						{ timeout: drawingTimeout, intervals: [0] }
					)
					.toBe(true);
				return offset;
			};
			const left = await headLookingAt('left', (offset) => offset < 0);
			const right = await headLookingAt('right', (offset) => offset > 0);
			// A figure that turns further one way leaves the two offsets unequal; the breath and the unmirrored lighting leave a fraction of the spread.
			expect(Math.abs(left + right)).toBeLessThan((right - left) / 3);
		}
		await expectNoViolations(page, pageErrors);
	});

	test('the speaker control names an element for both figures, which stay drawn while the dragged one moves', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);

		for (const choice of ['left', 'right', 'drag', 'nobody']) {
			await page.getByLabel(choice === 'drag' ? 'drag me' : choice, { exact: true }).check();
			await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
			await expect(page.locator('[data-speaker]:not([hidden])')).toHaveCount(choice === 'nobody' ? 0 : 1);
		}
		await page.getByLabel('drag me').check();
		const marker = page.locator('[data-speaker="drag"]');
		const before = await marker.boundingBox();
		await marker.hover();
		await page.mouse.down();
		await page.mouse.move(before!.x - 50, before!.y - 50);
		await page.mouse.up();
		expect((await marker.boundingBox())!.x).toBeLessThan(before!.x);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	/** A mono recording of a tone, as the bytes of a PCM WAV file: `seconds` long, at 8000 samples a second. */
	function toneRecording(seconds: number): Buffer {
		const rate = 8000;
		const samples = Math.round(rate * seconds);
		const bytes = Buffer.alloc(44 + 2 * samples);
		bytes.write('RIFF', 0);
		bytes.writeUInt32LE(36 + 2 * samples, 4);
		bytes.write('WAVEfmt ', 8);
		bytes.writeUInt32LE(16, 16);
		bytes.writeUInt16LE(1, 20);
		bytes.writeUInt16LE(1, 22);
		bytes.writeUInt32LE(rate, 24);
		bytes.writeUInt32LE(2 * rate, 28);
		bytes.writeUInt16LE(2, 32);
		bytes.writeUInt16LE(16, 34);
		bytes.write('data', 36);
		bytes.writeUInt32LE(2 * samples, 40);
		for (let sample = 0; sample < samples; sample++) bytes.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * sample) / rate)), 44 + 2 * sample);
		return bytes;
	}

	test('the speak controls tell both figures a sentence with a synthesized vowel, without a voice and no more, and the figures stay drawn', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const status = page.locator('#voice-status');
		await expect(status).toHaveText('quiet');

		await page.getByLabel('oh', { exact: true }).check();
		await page.getByRole('button', { name: 'speak', exact: true }).click();
		await expect(status).toHaveText('speaking oh (audio running)');
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		await expectTwoDrawings(page);

		await page.getByRole('button', { name: 'speak without a voice' }).click();
		await expect(status).toHaveText('speaking without a voice');
		await page.getByRole('button', { name: 'stop' }).click();
		await expect(status).toHaveText('quiet');
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('the sequence control tells both figures a sentence timed by sounds, and they stay drawn through a stall, a pause and a mood', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const status = page.locator('#voice-status');

		await page.getByRole('button', { name: 'speak a sequence' }).click();
		await expect(status).toHaveText('speaking a sequence over aa (audio running)');
		await page.getByRole('button', { name: 'stall the sequence' }).click();
		await page.getByLabel('happy', { exact: true }).check();
		await page.getByRole('button', { name: 'pause audio' }).click();
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		await expectTwoDrawings(page);
		await page.getByRole('button', { name: 'resume audio' }).click();
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		await expectTwoDrawings(page);

		await page.getByRole('button', { name: 'stop' }).click();
		await expect(status).toHaveText('quiet');
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('the mood choice changes the face of the figure that speaks, a fresh figure is told at once, and none returns the face, with both figures still drawn', async ({ page }) => {
		// Held still, a figure's face changes only with the mood. The phone-wide figure lies in the viewport; both are told by the one control.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const figure = page.locator('canvas').nth(0);
		const pictures = () => figure.screenshot();
		const differs = (first: Buffer, second: Buffer) => differingPixels(page, first, second);
		const pickFigure = () => page.locator('#picker').setInputFiles({ name: 'figure.vrm', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildConformantVrm()) });
		// Both figures are the picked one, so every picture is of the same model in the same state: speaking, held still.
		await pickFigure();
		await expectTwoDrawings(page);
		await page.getByRole('button', { name: 'speak without a voice' }).click();
		// A figure settles after its mount (its spring bones restart at the pose), and it blinks on its own schedule, so a picture counts once the next one, beyond a blink later, no longer differs.
		const settledPicture = async () => {
			let latest = await pictures();
			await expect
				.poll(
					async () => {
						await untilFramesHaveRunFor(page, beyondABlinkMilliseconds);
						const next = await pictures();
						const moved = await differs(latest, next);
						latest = next;
						return moved;
					},
					{ timeout: drawingTimeout }
				)
				.toBeLessThan(shownPixels / 10);
			return latest;
		};
		const neutral = await settledPicture();

		await page.getByLabel('surprised', { exact: true }).check();
		await expect.poll(async () => differs(neutral, await pictures())).toBeGreaterThan(shownPixels);
		const surprised = await settledPicture();
		await page.getByLabel('none', { exact: true }).check();
		await expect.poll(async () => differs(surprised, await pictures())).toBeGreaterThan(shownPixels);
		await expect.poll(async () => differs(neutral, await pictures())).toBeLessThan(shownPixels);

		await page.getByLabel('surprised', { exact: true }).check();
		await pickFigure();
		await expectTwoDrawings(page);
		const fresh = await settledPicture();
		expect(await differs(neutral, fresh)).toBeGreaterThan(shownPixels);
		// The head sways with the breath, a pixel or so, so the fresh face is compared as the sway passes the pose of the earlier picture.
		await expect.poll(async () => differs(surprised, await pictures()), { timeout: drawingTimeout }).toBeLessThan(shownPixels);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('a picked audio file is played once and the figures are told when it ends', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const status = page.locator('#voice-status');

		await page.locator('#voice-picker').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneRecording(1) });
		await expect(status).toHaveText('speaking tone.wav (audio running)');
		await expect(status).toHaveText('quiet', { timeout: drawingTimeout });
		await page.locator('#voice-picker').setInputFiles({ name: 'not-audio.wav', mimeType: 'audio/wav', buffer: Buffer.from('plain text') });
		await expect(status).toHaveText('not audio');
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	for (const [control, expected] of [
		['stop', 'quiet'],
		['speak without a voice', 'speaking without a voice']
	] as const) {
		test(`a picked audio file that is still decoding does not speak after ${control}`, async ({ page }) => {
			await page.addInitScript(() => {
				const held = window as unknown as { releaseDecode: () => void; decodeStarted: boolean; decodeFinished: boolean };
				const gate = new Promise<void>((release) => (held.releaseDecode = release));
				const decode = AudioContext.prototype.decodeAudioData;
				AudioContext.prototype.decodeAudioData = async function (this: AudioContext, bytes: ArrayBuffer) {
					held.decodeStarted = true;
					const recording = await decode.call(this, bytes);
					await gate;
					held.decodeFinished = true;
					return recording;
				};
			});
			const pageErrors = await openStage(page, stage);
			await expectTwoDrawings(page);
			const status = page.locator('#voice-status');

			await page.locator('#voice-picker').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneRecording(30) });
			await page.waitForFunction(() => (window as unknown as { decodeStarted?: boolean }).decodeStarted === true);
			await page.getByRole('button', { name: control, exact: true }).click();
			await expect(status).toHaveText(expected);
			await page.evaluate(() => (window as unknown as { releaseDecode: () => void }).releaseDecode());
			await page.waitForFunction(() => (window as unknown as { decodeFinished?: boolean }).decodeFinished === true);
			await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

			await expect(status).toHaveText(expected);
			await expectTwoDrawings(page);
			await expectNoViolations(page, pageErrors);
		});
	}

	test('figures picked while the agent speaks are drawn and the stage still holds the sentence', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		await page.getByRole('button', { name: 'speak without a voice' }).click();

		await page.locator('#picker').setInputFiles({ name: 'figure.vrm', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildConformantVrm()) });
		await expectTwoDrawings(page);
		await expect(page.locator('#voice-status')).toHaveText('speaking without a voice');
		await expectNoViolations(page, pageErrors);
	});

	test('a picked figure replaces both drawings on fresh canvases', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const previousCanvas = await page.locator('canvas').nth(0).elementHandle();

		await page.locator('#picker').setInputFiles({
			name: 'figure.vrm',
			mimeType: 'model/gltf-binary',
			buffer: Buffer.from(buildConformantVrm())
		});
		await expect.poll(() => previousCanvas!.evaluate((canvas) => canvas.isConnected), { timeout: drawingTimeout }).toBe(false);
		await expectTwoDrawings(page);
		await expectNoViolations(page, pageErrors);
	});

	test('a framing chosen while a figure mounts is the framing the finished figure shows', async ({ page }) => {
		// Under reduced motion a change is a cut, so the finished picture is the framing itself and no glide is left to wait for.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		const figure = page.locator('canvas').nth(0);
		await page.getByRole('button', { name: 'full body' }).click();
		await expect.poll(async () => differingPixels(page, await figure.screenshot(), await figure.screenshot()), { timeout: drawingTimeout }).toBeLessThan(shownPixels);
		const inFullBody = await figure.screenshot();
		await page.getByRole('button', { name: 'shoulders' }).click();

		// The choice is made the moment the pick puts fresh canvases on the stage, so it falls inside the mounts the pick starts, however fast they are.
		await page.evaluate((figureBytes) => {
			const chooseFullBody = () => document.querySelector<HTMLButtonElement>('#framing [data-framing="fullBody"]')!.click();
			const observer = new MutationObserver(() => {
				observer.disconnect();
				chooseFullBody();
			});
			observer.observe(document.querySelector('#stage')!, { childList: true, subtree: true });
			const files = new DataTransfer();
			files.items.add(new File([new Uint8Array(figureBytes)], 'figure.vrm', { type: 'model/gltf-binary' }));
			const picker = document.querySelector<HTMLInputElement>('#picker')!;
			picker.files = files.files;
			picker.dispatchEvent(new Event('change', { bubbles: true }));
		}, [...buildConformantVrm()]);
		await expectTwoDrawings(page);
		await expect
			.poll(async () => differingPixels(page, inFullBody, await page.locator('canvas').nth(0).screenshot()), { timeout: drawingTimeout })
			.toBeLessThan(shownPixels);
		await expectNoViolations(page, pageErrors);
	});

	test('a picked file that is no figure ends both drawings with their signal and offers mount again', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);

		await pickNotAFigure(page);
		await expect(page.locator('canvas[data-signal="refused"]')).toHaveCount(2, { timeout: drawingTimeout });
		await expect(page.getByRole('button', { name: 'mount again' })).toHaveCount(2);
		await expect(page.getByRole('button', { name: 'mount again' }).first()).toBeVisible();
		await expectNoViolations(page, pageErrors);
	});

	test('mount again replaces an ended canvas with a fresh one', async ({ page }) => {
		const pageErrors = await openStage(page, stage);
		await expectTwoDrawings(page);
		await pickNotAFigure(page);
		await expect(page.getByRole('button', { name: 'mount again' })).toHaveCount(2, { timeout: drawingTimeout });
		const endedCanvas = await page.locator('canvas').nth(0).elementHandle();

		await page.getByRole('button', { name: 'mount again' }).first().click();
		await expect.poll(() => endedCanvas!.evaluate((canvas) => canvas.isConnected), { timeout: drawingTimeout }).toBe(false);
		await expect(page.locator('canvas')).toHaveCount(2);
		await expect(page.locator('canvas[data-signal="refused"]')).toHaveCount(2, { timeout: drawingTimeout });
		await expect(page.getByRole('button', { name: 'mount again' })).toHaveCount(2);
		await expectNoViolations(page, pageErrors);
	});
});
