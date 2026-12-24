// What the browser tests share to read a figure's mouth: its rows and the nose's centre in the next picture, the wait for a mouth, the mouth a figure rests in, and the timed voice a look's mouth follows.
import { expect, vi } from 'vitest';
import { mouthShape } from '../src/expressions.js';
import type { SpokenSound } from '../src/mountOptions.js';
import { activatePage, centreOf, mouthRows } from './browserCanvas.js';
import type { FigureWatch } from './figureWatch.js';
import { syntheticSequence, type SyntheticSequence } from './syntheticVoice.js';

/** The rows by which an open vowel's mouth has to exceed the closed one, and by which the flat vowel's has to fall short of it, at a canvas 200 wide; the sway of the head moves a closed mouth by a row. */
export const openedRows = 4;
export const flattenedRows = 3;
export const swayRows = 1;
/**
 * The rows a closed mouth's window gains or loses for each pixel, at a canvas 200 wide, that the nose rises or sinks from another pose: the nose stands
 * out of the face just above the mouth, and a head turned up shows more of the mouth below it, one turned down less, from the first fraction of a pixel.
 * A closed mouth stays within these of a picture of it at every pose the idle glance reaches, and an open vowel's mouth lies beyond them at every one.
 */
export const rowsPerShiftedPixel = 1.25;

/** How far the sway moves the nose, in pixels at a canvas 200 wide; the idle glance turns it by far more, and the glance moves a closed mouth's rows by more than the sway does. */
const swayPixels = 2;
/** The pictures in which a mouth that should not move is judged, every one of them, and over which the head's resting pose is read. */
export const stillPictures = 15;

/** The mouth's rows and the nose's centre in one picture. */
export interface MouthPicture {
	readonly rows: number;
	readonly nose: { readonly x: number; readonly y: number };
}

/** Whether `picture` shows the nose where the sway leaves it around `pose`'s. */
function atRest(picture: MouthPicture, pose: MouthPicture): boolean {
	return Math.abs(picture.nose.x - pose.nose.x) <= swayPixels && Math.abs(picture.nose.y - pose.nose.y) <= swayPixels;
}

/** The mouth and the nose among a picture's features. */
function pictureOf(features: Awaited<ReturnType<FigureWatch['featuresNow']>>): MouthPicture {
	return { rows: mouthRows(features), nose: centreOf(features.nose) };
}

/** The readings of a test's watch, which `watch` hands over when they are read, as a test starts its watch only in `beforeEach`. */
export function mouthReader(watch: () => FigureWatch) {
	/** The watch whose frames the test stepped, if it did: a test's watch is a new one, so the next test reads the page's frames again. */
	let steppedWatch: FigureWatch | undefined;

	/** Takes the frames over from the page's clock, before the figure is mounted; from then on every reading is of the next step at 60 Hz, which no runner's speed changes, as the figure's idle time (its glance and blink) is then the same on every one. */
	async function stepFrames(): Promise<void> {
		steppedWatch = watch();
		await steppedWatch.takeOverFrames();
	}

	/** The face features of the figure's next picture: of the next step once the frames are stepped, otherwise after the page's next frames. */
	async function featuresNow(canvas: HTMLCanvasElement) {
		if (steppedWatch !== watch()) return watch().featuresNow(canvas);
		await vi.waitFor(() => expect(watch().framesPending()).toBeGreaterThan(0), { timeout: 5000 });
		return watch().featuresOfNextStep(canvas);
	}

	/** The rows the mouth covers in the figure's next picture. */
	async function mouthNow(canvas: HTMLCanvasElement): Promise<number> {
		return mouthRows(await featuresNow(canvas));
	}

	/** The mouth and the nose in the figure's next picture. */
	async function pictureNow(canvas: HTMLCanvasElement): Promise<MouthPicture> {
		return pictureOf(await featuresNow(canvas));
	}

	/** Waits until the rows the mouth covers are rows for which `test` holds. */
	async function waitForMouth(canvas: HTMLCanvasElement, test: (rows: number) => boolean): Promise<void> {
		await vi.waitFor(async () => expect(test(await mouthNow(canvas))).toBe(true), { timeout: 15000 });
	}

	/**
	 * The picture with the median mouth among those at the head's most common pose in the next `stillPictures` pictures, which the idle glance cannot
	 * outvote; its rows and its nose come from one picture, as the sway's reach around that pose spans more than a pixel of the nose's height.
	 */
	async function restingMouth(canvas: HTMLCanvasElement): Promise<MouthPicture> {
		const pictures: MouthPicture[] = [];
		for (let picture = 0; picture < stillPictures; picture++) pictures.push(await pictureNow(canvas));
		const atPose = (pose: MouthPicture) => pictures.filter((picture) => atRest(picture, pose));
		const commonest = pictures.reduce((best, picture) => (atPose(picture).length > atPose(best).length ? picture : best));
		const byRows = atPose(commonest).sort((first, second) => first.rows - second.rows);
		return byRows[Math.floor(byRows.length / 2)]!;
	}

	return { stepFrames, mouthNow, pictureNow, waitForMouth, restingMouth };
}

/** A timed voice says an open `a` for its first hundred seconds and a closed `m` for the next, long enough that the running position stays in the sound a test seeks into. */
const timedSounds: readonly SpokenSound[] = ['a', 'm'].map((ipa, index) => ({ ipa, start: index * 100, end: (index + 1) * 100 }));
export const insideA = 50;
const insideM = 150;

/** The voices with timed sounds a test starts, each on a running audio context of its own; `end` stops them and closes the contexts. */
export function timedVoices() {
	const started: { context: AudioContext; voice: SyntheticSequence }[] = [];

	async function start(): Promise<SyntheticSequence> {
		await activatePage();
		const context = new AudioContext();
		await context.resume();
		const voice = syntheticSequence(context, mouthShape.aa, timedSounds);
		started.push({ context, voice });
		return voice;
	}

	async function end(): Promise<void> {
		await Promise.all(
			started.splice(0).map(({ context, voice }) => {
				voice.stop();
				return context.close();
			})
		);
	}

	return { start, end };
}

/** Waits until the mouth of the figure on `canvas` follows the sounds of the timed `voice`: open in its `a`, closed in its `m`. */
export async function mouthFollows(watch: FigureWatch, canvas: HTMLCanvasElement, voice: SyntheticSequence): Promise<void> {
	const rowsAt = async (seconds: number) => {
		voice.seek(seconds);
		await watch.featuresNow(canvas);
		return mouthRows(await watch.featuresNow(canvas));
	};
	await vi.waitFor(async () => expect((await rowsAt(insideA)) - (await rowsAt(insideM))).toBeGreaterThanOrEqual(openedRows - swayRows), { timeout: 30_000 });
}
