import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { activatePage, centreOf, emulateReducedMotion, faceDifference, nextFrame, readPixels, removeSpeakers, restorePageVisibility, setPageVisibility, speakerAt, spotsOf } from '../tests/browserCanvas.js';
import { vrmParts } from '../tests/figureFixtures.js';
import { buildGlb } from '../tests/glbBuilder.js';
import { chinPoseShare, drawNear, startFigureWatch, type FigureWatch } from '../tests/figureWatch.js';
import { flattenedRows, mouthReader, openedRows, rowsPerShiftedPixel, stillPictures, swayRows, type MouthPicture } from '../tests/mouthReader.js';
import { syntheticVoice, type SyntheticVoice } from '../tests/syntheticVoice.js';
import { figureMood, mouthShape, type FigureMood, type MouthShape } from './expressions.js';
import type { FigureHandle } from './mountOptions.js';
import { figureSignal } from './signals.js';
import { analysisWindowLength } from './vowelWeights.js';

/** How far a speaker at the far side of the page turns the nose, in pixels at a canvas 200 wide, and how far the thinking look turns it the other way. */
const turnedPixels = 10;
/** The dark pixels of the face a neutral picture differs from the neutral baseline by, at most, with the idle motion held or the same in both, and the fewest a shown mood's differs by; the least any of the five moods moves is well over the first. */
const neutralFaceDifference = 60;
const shownFaceDifference = 100;
/** What a settled face's consecutive pictures differ by at most, and how many of them in a row show the face has stopped easing. */
const settledFaceDifference = 30;
const settledPictures = 3;
/** The pictures over whose least difference the face is judged. */
const shownPictures = 7;
/** The share the draws of a figure and of its twin lie near, so both live the same idle motion; this share turns the head far in a glance, which the comparison has to withstand. */
const wideGlanceShare = 0.9;
const farRight = 5000;
const level = 100;

describe('a figure whose agent speaks', () => {
	let watch: FigureWatch;
	const { stepFrames, mouthNow, pictureNow, waitForMouth, restingMouth } = mouthReader(() => watch);
	const contexts: AudioContext[] = [];
	const voices: SyntheticVoice[] = [];

	beforeEach(async () => {
		watch = startFigureWatch();
		await activatePage();
	});

	afterEach(async () => {
		watch.end();
		restorePageVisibility();
		voices.splice(0).forEach((voice) => voice.stop());
		removeSpeakers();
		await Promise.all(contexts.splice(0).map((context) => (context.state === 'closed' ? undefined : context.close())));
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	});

	/** A running audio context of the page. */
	async function runningContext(): Promise<AudioContext> {
		const context = new AudioContext();
		contexts.push(context);
		await context.resume();
		return context;
	}

	/** A voice of real nodes holding `vowel`, silent when its `gain` is 0. */
	function voiceOn(context: AudioContext, vowel: MouthShape, gain?: number): GainNode {
		const voice = syntheticVoice(context, vowel, gain);
		voices.push(voice);
		return voice.output;
	}

	/** The analysers `context` has made so far, in the order it made them; the context still makes real ones. */
	function analysersOf(context: AudioContext): () => AnalyserNode[] {
		const creation = vi.spyOn(context, 'createAnalyser');
		return () => creation.mock.results.flatMap((result) => (result.type === 'return' ? [result.value] : []));
	}

	/** The nose in the figure's next picture. */
	async function noseNow(canvas: HTMLCanvasElement) {
		return centreOf((await watch.featuresNow(canvas)).nose);
	}

	/** Expects the mouth to lie, in each of the next `stillPictures` pictures, within the flat vowel's distance of `resting` plus what the nose's rise or sink from it adds to or takes from a closed mouth's rows. */
	async function expectMouthStays(canvas: HTMLCanvasElement, resting: MouthPicture): Promise<void> {
		for (let read = 0; read < stillPictures; read++) {
			const picture = await pictureNow(canvas);
			const shift = Math.abs(resting.nose.y - picture.nose.y);
			expect(Math.abs(picture.rows - resting.rows)).toBeLessThan(flattenedRows + rowsPerShiftedPixel * shift);
		}
	}

	/** A figure mounted with a running context and the analysers it makes; with `stepped` its frames are the 60 Hz steps the readings take, from before the mount. */
	async function figureWithContext(stepped = false): Promise<{ canvas: HTMLCanvasElement; handle: FigureHandle; context: AudioContext; analysers: () => AnalyserNode[] }> {
		if (stepped) await stepFrames();
		const context = await runningContext();
		const analysers = analysersOf(context);
		return { ...(await watch.mountFigure()), context, analysers };
	}

	describe.each([
		['normal motion', false],
		['reduced motion', true]
	])('in %s', (_, reduced) => {
		beforeEach(async () => {
			if (reduced) await emulateReducedMotion();
		});

		it('opens the mouth for a synthesized open vowel and closes it on speak(null)', async () => {
			const { canvas, handle, context } = await figureWithContext();
			const resting = await mouthNow(canvas);

			handle.speak({ voice: voiceOn(context, mouthShape.aa) });
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);
			handle.speak(null);

			await waitForMouth(canvas, (rows) => rows <= resting + swayRows);
		});

		it('gives two mouth shapes for two vowels', async () => {
			const { canvas, handle, context } = await figureWithContext();
			const resting = await mouthNow(canvas);

			handle.speak({ voice: voiceOn(context, mouthShape.aa) });
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);
			handle.speak({ voice: voiceOn(context, mouthShape.ih) });

			await waitForMouth(canvas, (rows) => rows <= resting - flattenedRows);
		});

		it('keeps the mouth closed for silence on a tapped voice and for speak({})', async () => {
			const { canvas, handle, context, analysers } = await figureWithContext(true);
			const resting = await restingMouth(canvas);

			handle.speak({ voice: voiceOn(context, mouthShape.aa, 0) });
			expect(analysers()).toHaveLength(1);
			await expectMouthStays(canvas, resting);
			handle.speak({});
			await expectMouthStays(canvas, resting);
		});
	});

	describe('the tap', () => {
		it('gives its analyser the smallest block that covers the window the analysis reads', async () => {
			const { handle, context, analysers } = await figureWithContext();

			handle.speak({ voice: voiceOn(context, mouthShape.aa) });

			const block = analysers()[0]!.fftSize;
			expect(block).toBeGreaterThanOrEqual(analysisWindowLength(context.sampleRate));
			expect(block / 2).toBeLessThan(analysisWindowLength(context.sampleRate));
		});

		it('connects its own analyser to a voice once, keeps it for the same voice and disconnects exactly it once on speak(null)', async () => {
			const { handle, context, analysers } = await figureWithContext();
			const voice = voiceOn(context, mouthShape.aa);
			const connect = vi.spyOn(voice, 'connect');
			const disconnect = vi.spyOn(voice, 'disconnect');

			handle.speak({ voice });
			handle.speak({ voice });

			expect(analysers()).toHaveLength(1);
			expect(connect).toHaveBeenCalledTimes(1);
			expect(connect.mock.calls[0]).toHaveLength(1);
			expect(connect.mock.calls[0]![0]).toBe(analysers()[0]);
			expect(disconnect).not.toHaveBeenCalled();

			handle.speak(null);
			handle.speak(null);
			handle.speak({});
			handle.dispose();

			expect(disconnect).toHaveBeenCalledTimes(1);
			expect(disconnect.mock.calls[0]).toHaveLength(1);
			expect(disconnect.mock.calls[0]![0]).toBe(analysers()[0]);
		});

		it('releases the first voice and follows the second when another voice comes', async () => {
			const { canvas, handle, context, analysers } = await figureWithContext();
			const resting = await mouthNow(canvas);
			const first = voiceOn(context, mouthShape.aa);
			const second = voiceOn(context, mouthShape.ih);
			const firstDisconnect = vi.spyOn(first, 'disconnect');
			const secondConnect = vi.spyOn(second, 'connect');
			const secondDisconnect = vi.spyOn(second, 'disconnect');

			handle.speak({ voice: first });
			handle.speak({ voice: second });

			expect(analysers()).toHaveLength(2);
			expect(firstDisconnect).toHaveBeenCalledTimes(1);
			expect(firstDisconnect.mock.calls[0]![0]).toBe(analysers()[0]);
			expect(secondConnect).toHaveBeenCalledTimes(1);
			expect(secondConnect.mock.calls[0]![0]).toBe(analysers()[1]);
			expect(secondDisconnect).not.toHaveBeenCalled();
			await waitForMouth(canvas, (rows) => rows <= resting - flattenedRows);
		});

		it('releases the tap on speak({}) and connects nothing to a destination', async () => {
			const { handle, context, analysers } = await figureWithContext();
			const voice = voiceOn(context, mouthShape.aa);
			const connect = vi.spyOn(voice, 'connect');
			const disconnect = vi.spyOn(voice, 'disconnect');

			handle.speak({ voice });
			handle.speak({});

			expect(disconnect).toHaveBeenCalledTimes(1);
			expect(disconnect.mock.calls[0]![0]).toBe(analysers()[0]);
			expect(connect.mock.calls.map(([target]) => target)).toEqual([analysers()[0]]);
		});

		it('reads nothing while the page is hidden and follows the voice again when it is shown', async () => {
			const { canvas, handle, context, analysers } = await figureWithContext();
			const resting = await mouthNow(canvas);
			handle.speak({ voice: voiceOn(context, mouthShape.aa) });
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);
			const reads = vi.spyOn(analysers()[0]!, 'getFloatTimeDomainData');

			setPageVisibility('hidden');
			const hiddenAt = reads.mock.calls.length;
			await nextFrame();
			await nextFrame();
			expect(reads.mock.calls).toHaveLength(hiddenAt);

			setPageVisibility('visible');
			await vi.waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(hiddenAt));
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);
		});

		it('does not read a suspended context, and follows the voice once the context runs', async () => {
			const { canvas, handle, context } = await figureWithContext(true);
			const resting = await restingMouth(canvas);
			await context.suspend();

			handle.speak({ voice: voiceOn(context, mouthShape.aa) });
			await expectMouthStays(canvas, resting);
			await context.resume();

			await waitForMouth(canvas, (rows) => rows >= resting.rows + openedRows);
		});

		it('closes the mouth while a context that was running is suspended, and opens it again once the context runs', async () => {
			const { canvas, handle, context } = await figureWithContext(true);
			const resting = await restingMouth(canvas);
			handle.speak({ voice: voiceOn(context, mouthShape.aa) });
			await waitForMouth(canvas, (rows) => rows >= resting.rows + openedRows);

			await context.suspend();
			await waitForMouth(canvas, (rows) => rows <= resting.rows + swayRows);
			await expectMouthStays(canvas, resting);
			await context.resume();

			await waitForMouth(canvas, (rows) => rows >= resting.rows + openedRows);
		});
	});

	describe('a voice that cannot be tapped', () => {
		/** The faults a host's voice can have, each as a way to arrange them on a running context; `tapped` is whether the context makes an analyser. */
		const faults: readonly [string, (context: AudioContext) => unknown][] = [
			[
				'a connect that throws',
				(context) => {
					const voice = voiceOn(context, mouthShape.aa);
					vi.spyOn(voice, 'connect').mockImplementation(() => {
						throw new Error('refused');
					});
					return voice;
				}
			],
			[
				'a createAnalyser that throws',
				(context) => {
					vi.spyOn(context, 'createAnalyser').mockImplementation(() => {
						throw new Error('refused');
					});
					return voiceOn(context, mouthShape.aa);
				}
			],
			['a string', () => 'a voice'],
			['a plain object', () => ({ connect: () => undefined })]
		];

		it.each(faults)('speaks with a still mouth and throws nothing for %s', async (_, arrange) => {
			const { canvas, handle, context } = await figureWithContext(true);
			const resting = await restingMouth(canvas);
			const voice = arrange(context);

			expect(() => handle.speak({ voice } as { voice: AudioNode })).not.toThrow();
			await expectMouthStays(canvas, resting);
			expect(() => handle.speak(null)).not.toThrow();
			expect(handle.signal).toBe(figureSignal.drawn);
		});

		it('speaks with a still mouth and makes no analyser on a closed context', async () => {
			const { canvas, handle, context, analysers } = await figureWithContext(true);
			const resting = await restingMouth(canvas);
			const voice = voiceOn(context, mouthShape.aa);
			await context.close();

			expect(() => handle.speak({ voice })).not.toThrow();
			await expectMouthStays(canvas, resting);
			expect(analysers()).toHaveLength(0);
		});

		it('releases a voice whose analyser cannot be read, with a still mouth and the figure still drawn', async () => {
			const { canvas, handle, context } = await figureWithContext(true);
			const resting = await restingMouth(canvas);
			const realCreate = AudioContext.prototype.createAnalyser.bind(context);
			const unreadable: AnalyserNode[] = [];
			vi.spyOn(context, 'createAnalyser').mockImplementation(() => {
				const analyser = realCreate();
				analyser.getFloatTimeDomainData = () => {
					throw new Error('unreadable');
				};
				unreadable.push(analyser);
				return analyser;
			});
			const voice = voiceOn(context, mouthShape.aa);
			const disconnect = vi.spyOn(voice, 'disconnect');

			expect(() => handle.speak({ voice })).not.toThrow();
			await expectMouthStays(canvas, resting);

			expect(disconnect).toHaveBeenCalledTimes(1);
			expect(disconnect.mock.calls[0]![0]).toBe(unreadable[0]);
			expect(handle.signal).toBe(figureSignal.drawn);
		});

		it('closes the mouth on speak(null) without a throw when the host disconnected the voice from everything', async () => {
			const { canvas, handle, context } = await figureWithContext();
			const resting = await mouthNow(canvas);
			const voice = voiceOn(context, mouthShape.aa);
			handle.speak({ voice });
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);

			voice.disconnect();

			expect(() => handle.speak(null)).not.toThrow();
			await waitForMouth(canvas, (rows) => rows <= resting + swayRows);
		});

		it('throws nothing and creates no node when the context closes while speaking, then on speak(null), speak again and dispose', async () => {
			const { canvas, handle, context, analysers } = await figureWithContext();
			const resting = await mouthNow(canvas);
			const voice = voiceOn(context, mouthShape.aa);
			handle.speak({ voice });
			await waitForMouth(canvas, (rows) => rows >= resting + openedRows);

			await context.close();

			expect(() => handle.speak(null)).not.toThrow();
			expect(() => handle.speak({ voice })).not.toThrow();
			expect(() => handle.dispose()).not.toThrow();
			expect(analysers()).toHaveLength(1);
		});
	});

	describe('the order of the states', () => {
		it('shows neither the thinking look nor the turn to a speaker while the agent speaks, and both in order after speak(null)', async () => {
			await emulateReducedMotion();
			drawNear(chinPoseShare);
			const { canvas, handle, context } = await figureWithContext();
			const resting = await noseNow(canvas);
			const voice = voiceOn(context, mouthShape.aa);
			const speaker = speakerAt(farRight, level);

			handle.speak({ voice });
			handle.think(true);
			handle.listen(speaker);
			const speaking = await noseNow(canvas);
			handle.speak(null);
			const thinking = await noseNow(canvas);
			handle.think(false);
			const listening = await noseNow(canvas);

			expect(speaking).toEqual(resting);
			expect(thinking.x).toBeLessThan(resting.x - turnedPixels);
			expect(listening.x).toBeGreaterThan(resting.x + turnedPixels);
		});
	});

	describe.each([
		['normal motion', false],
		['reduced motion', true]
	])('the mood of a sentence in %s', (_, reduced) => {
		beforeEach(async () => {
			if (reduced) await emulateReducedMotion();
		});

		type Face = Awaited<ReturnType<FigureWatch['featuresNow']>>;

		/** By how much the face differs, in the next picture, from what it is compared with. */
		type Comparison = () => Promise<number>;

		/** The face on `canvas` against `baseline`, one earlier picture, which the idle motion of normal motion moves away from. */
		function against(canvas: HTMLCanvasElement, baseline: Face): Comparison {
			return async () => faceDifference(baseline, await watch.featuresNow(canvas));
		}

		/** The face on `canvas` against the one on `twin` after the same next step of the stepped clock: two figures that live the same idle motion, so only a mood tells them apart. */
		function againstTwin(canvas: HTMLCanvasElement, twin: HTMLCanvasElement): Comparison {
			return async () => {
				const face = await watch.featuresOfNextStep(canvas);
				return faceDifference(spotsOf(readPixels(twin), twin.width, twin.height), face);
			};
		}

		/** The least difference of `shownPictures` pictures: a mood that shows differs in every one, and a blink that covers a few of them cannot make a neutral face differ in all. */
		async function leastDifference(compare: Comparison): Promise<number> {
			const differences: number[] = [];
			for (let read = 0; read < shownPictures; read++) differences.push(await compare());
			return Math.min(...differences);
		}

		/** Waits until the face differs by a number that `test` accepts. */
		async function waitForFace(compare: Comparison, test: (difference: number) => boolean): Promise<void> {
			await vi.waitFor(async () => expect(test(await leastDifference(compare))).toBe(true), { timeout: 15000 });
		}

		/** Waits until the face has stopped easing: three pictures in a row differ from the one before by less than a settled face's difference. */
		async function waitForSettledFace(canvas: HTMLCanvasElement): Promise<void> {
			let previous = await watch.featuresNow(canvas);
			let steady = 0;
			await vi.waitFor(
				async () => {
					const next = await watch.featuresNow(canvas);
					steady = faceDifference(previous, next) < settledFaceDifference ? steady + 1 : 0;
					previous = next;
					expect(steady).toBeGreaterThanOrEqual(settledPictures);
				},
				{ timeout: 15000 }
			);
		}

		/** The mouth of a figure that speaks `mood` with no voice once the mood has eased in: what a voice has to open further. */
		async function moodMouth(canvas: HTMLCanvasElement, handle: FigureHandle): Promise<MouthPicture> {
			handle.speak({ mood: figureMood.angry });
			await waitForSettledFace(canvas);
			return restingMouth(canvas);
		}

		const shown = (difference: number) => difference >= shownFaceDifference;
		const neutral = (difference: number) => difference < neutralFaceDifference;

		it.each(Object.values(figureMood))('changes the face from the neutral one while the agent speaks %s', async (mood) => {
			const { canvas, handle } = await watch.mountFigure();
			const baseline = await watch.featuresNow(canvas);

			handle.speak({ mood });

			if (reduced) expect(shown(faceDifference(baseline, await watch.featuresOfNextFrame(canvas)))).toBe(true);
			else await waitForFace(against(canvas, baseline), shown);
		});

		it('shows two moods differently', async () => {
			const { canvas, handle } = await watch.mountFigure();
			const baseline = await watch.featuresNow(canvas);

			handle.speak({ mood: figureMood.happy });
			await waitForFace(against(canvas, baseline), shown);
			const happy = await watch.featuresNow(canvas);
			handle.speak({ mood: figureMood.sad });

			await waitForFace(against(canvas, happy), shown);
		});

		it.each([
			['speak(null)', (handle: FigureHandle) => handle.speak(null)],
			['a sentence without a mood', (handle: FigureHandle) => handle.speak({})]
		])('returns the face to the neutral one on %s', async (_, next) => {
			drawNear(wideGlanceShare);
			await watch.takeOverFrames();
			const { canvas, handle } = await watch.mountFigure();
			const { canvas: twin } = await watch.mountFigure();
			await vi.waitFor(() => expect(watch.framesPending()).toBe(2));
			const difference = againstTwin(canvas, twin);
			handle.speak({ mood: figureMood.surprised });
			await waitForFace(difference, shown);

			next(handle);

			await waitForFace(difference, neutral);
		});

		// The sway and the glance move a neutral face between a baseline and a later picture; held still, a face that stays neutral reads the same.
		describe.runIf(reduced)('with a value that is no mood', () => {
			it.each([
				['a name that is no mood', 'furious'],
				['a number', 7],
				['an object', { happy: true }]
			])('leaves the face neutral and throws nothing for %s', async (_, unknown) => {
				const { canvas, handle } = await watch.mountFigure();
				const baseline = await watch.featuresNow(canvas);

				expect(() => handle.speak({ mood: unknown as FigureMood })).not.toThrow();

				expect(neutral(await leastDifference(against(canvas, baseline)))).toBe(true);
				await nextFrame();
				expect(neutral(await leastDifference(against(canvas, baseline)))).toBe(true);
			});
		});

		it('shows the mood over the thinking look and the turn to a speaker', async () => {
			const { canvas, handle } = await watch.mountFigure();
			const baseline = await watch.featuresNow(canvas);

			handle.think(true);
			handle.listen(speakerAt(farRight, level));
			handle.speak({ mood: figureMood.angry });

			await waitForFace(against(canvas, baseline), shown);
		});

		describe('with a voice', () => {
			it.each([
				['a figure whose mood expressions leave the mouth to its own default', undefined],
				[
					'a figure whose mood expressions block it',
					buildGlb(
						vrmParts(undefined, (json) => {
							for (const mood of Object.values(figureMood)) json.extensions.VRMC_vrm.expressions.preset[mood].overrideMouth = 'block';
						})
					)
				]
			])('opens the mouth beyond what the mood alone gives, for %s', async (_, bytes) => {
				const context = await runningContext();
				const { canvas, handle } = await watch.mountFigure(bytes);
				const moodOnly = await moodMouth(canvas, handle);

				handle.speak({ voice: voiceOn(context, mouthShape.aa), mood: figureMood.angry });

				await waitForMouth(canvas, (rows) => rows >= moodOnly.rows + openedRows);
			});
		});
	});

	it('keeps the tap of the same voice when the mood changes', async () => {
		const { handle, context, analysers } = await figureWithContext();
		const voice = voiceOn(context, mouthShape.aa);
		const disconnect = vi.spyOn(voice, 'disconnect');

		handle.speak({ voice, mood: figureMood.happy });
		handle.speak({ voice, mood: figureMood.sad });

		expect(analysers()).toHaveLength(1);
		expect(disconnect).not.toHaveBeenCalled();
	});

	describe('a figure that ended', () => {
		/** Speaks a voice, then ends the figure by `end`, and expects the tap released once and nothing tapped by a later `speak`. */
		async function expectReleasedAndDeaf(end: (canvas: HTMLCanvasElement, handle: FigureHandle) => Promise<void>): Promise<void> {
			const { canvas, handle, context, analysers } = await figureWithContext();
			const voice = voiceOn(context, mouthShape.aa);
			const disconnect = vi.spyOn(voice, 'disconnect');
			handle.speak({ voice });
			expect(analysers()).toHaveLength(1);

			await end(canvas, handle);

			expect(disconnect).toHaveBeenCalledTimes(1);
			expect(disconnect.mock.calls[0]![0]).toBe(analysers()[0]);
			expect(() => handle.speak({ voice })).not.toThrow();
			expect(() => handle.speak({ voice: voiceOn(context, mouthShape.ih) })).not.toThrow();
			expect(analysers()).toHaveLength(1);
		}

		it('releases the tap on dispose, and speak afterwards does nothing', async () => {
			await expectReleasedAndDeaf(async (_, handle) => handle.dispose());
		});

		it('releases the tap when the context is lost, and speak afterwards does nothing', async () => {
			await expectReleasedAndDeaf(async (canvas, handle) => {
				canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
				await vi.waitFor(() => expect(handle.signal).toBe(figureSignal.lost));
			});
		});

		it('releases the tap when the figure is too slow to keep, and speak afterwards does nothing', async () => {
			watch.end();
			watch = startFigureWatch(true);
			await expectReleasedAndDeaf(async (_, handle) => {
				await vi.waitFor(() => expect(handle.signal).toBe(figureSignal.slow), { timeout: 15000 });
			});
		});

		it('taps nothing on a refused figure', async () => {
			const context = await runningContext();
			const analysers = analysersOf(context);
			const { handle } = await watch.mountFigure(new Uint8Array([1, 2, 3]));

			expect(() => handle.speak({ voice: voiceOn(context, mouthShape.aa) })).not.toThrow();
			expect(() => handle.speak(null)).not.toThrow();

			expect(handle.signal).toBe(figureSignal.refused);
			expect(analysers()).toHaveLength(0);
		});
	});
});
