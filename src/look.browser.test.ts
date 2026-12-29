import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import {
	appendLookHost,
	centreOf,
	collectWindowErrors,
	edgeOf,
	elementAppears,
	ended,
	eyeSpan,
	faceDifference,
	fakeFrameClock,
	green,
	isGreen,
	isOutOfSight,
	isRaised,
	isTransparent,
	loseContext,
	nextFrame,
	readPixels,
	removeLookHosts,
	removeSpeakers,
	restorePageVisibility,
	sameFramingPixels,
	setPageVisibility,
	showReported,
	shown,
	speakerAt,
	spotsOf,
	type FrameClock
} from '../tests/browserCanvas.js';
import { buildArmUpClip } from '../tests/clipFixtures.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { chinPoseShare, drawNear, eyeSpanMountedIn, eyeSpansUntil, featuresAfter, loopStarted, raisedWithin, startFigureWatch, type FigureWatch } from '../tests/figureWatch.js';
import { heldAnswer, scriptFetch, type Answer } from '../tests/lookNetwork.js';
import { insideA, mouthFollows, timedVoices } from '../tests/mouthReader.js';
import { buildColouredRoomGlb } from '../tests/roomBuilder.js';
import { figureMood } from './expressions.js';
import { figureLookWith, loadDrawing, type DrawingLoad } from './figureLook.js';
import { figureFraming } from './framings.js';
import { figureGesture } from './gestures.js';
import type { FigureLook, LookHandle, LookReport } from './lookOptions.js';
import { runLooks, type LookStart } from './lookStep.js';
import { show } from './look.js';

const figurePath = '/looks/figure.vrm';
const secondPath = '/looks/second.vrm';
const clipPath = '/looks/wave.vrma';
const roomPath = '/looks/room.glb';
const figureLookOf: FigureLook = { kind: 'figure', path: figurePath };
const lookWithRoom: FigureLook = { ...figureLookOf, room: roomPath };

/** The nose turns this far, in pixels at a canvas 200 wide, toward a speaker at the far side and away for the thinking look. */
const turnedPixels = 10;
/** The dark pixels of the face a picture that shows a mood differs from a neutral one by, at least, at a canvas 200 wide. */
const shownFaceDifference = 100;
const farRight = 5000;
const level = 100;

describe('a figure look through show', { timeout: 60_000 }, () => {
	let watch: FigureWatch;
	const steps: LookHandle[] = [];
	const voices = timedVoices();

	beforeEach(() => {
		watch = startFigureWatch();
	});

	afterEach(async () => {
		steps.splice(0).forEach((step) => step.dispose());
		vi.useRealTimers();
		watch.end();
		removeSpeakers();
		removeLookHosts();
		await voices.end();
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	});

	/** A step over `looks` on a host of its own; the watch reads the canvas of each shown look from its first picture on. */
	function showLooks(looks: readonly FigureLook[], onReport: (report: LookReport, host: HTMLElement) => void = () => {}) {
		const look = showReported(looks, (report, host) => {
			if (report.state === 'shown') watch.watchCanvas(host.querySelector('canvas')!);
			onReport(report, host);
		});
		steps.push(look.step);
		return look;
	}

	const none: LookReport = { state: 'none' };

	it('draws the look into one canvas of its own in the host, with no class or style, and reports it shown', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const host = appendLookHost();
		const attributesBefore = host.getAttributeNames();
		const reports: LookReport[] = [];
		steps.push(show(host, [figureLookOf], { onReport: (report) => void reports.push(report) }));

		await vi.waitFor(() => expect(reports).toEqual([shown(figureLookOf)]), { timeout: 30_000 });

		expect([...host.children].map((child) => child.tagName)).toEqual(['CANVAS']);
		expect(host.firstElementChild!.getAttribute('class')).toBeNull();
		expect((host.firstElementChild as HTMLCanvasElement).style).toHaveLength(0);
		expect(host.getAttributeNames()).toEqual(attributesBefore);
	});

	it.each([
		['while the figure mounts', true],
		['as soon as the look tells shown', false]
	])('draws the first picture in the framing given before the mount, and eases to one given %s and to a later one', async (_, whileMounting) => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const face = await eyeSpanMountedIn(watch, figureFraming.face);
		const upperBody = await eyeSpanMountedIn(watch, figureFraming.upperBody);
		const shoulders = await eyeSpanMountedIn(watch, figureFraming.shoulders);
		let firstSpan: number | undefined;
		const look = showLooks([figureLookOf], (report, host) => {
			if (report.state !== 'shown') return;
			const canvas = host.querySelector('canvas')!;
			firstSpan = eyeSpan(spotsOf(readPixels(canvas), canvas.width, canvas.height));
			if (!whileMounting) look.step.frame(figureFraming.upperBody);
		});
		look.step.frame(figureFraming.face);
		const canvas = await elementAppears(look.host, 'canvas');
		if (whileMounting) look.step.frame(figureFraming.upperBody);
		// The figure's frames are stepped from before its loop starts, so no frame of the page eases past what the steps read.
		await watch.takeOverFrames();
		await look.reported(shown(figureLookOf));
		expect(Math.abs(firstSpan! - face)).toBeLessThanOrEqual(sameFramingPixels);

		await loopStarted(canvas);
		const toUpperBody = await eyeSpansUntil(watch, canvas, (span) => span <= upperBody + sameFramingPixels);
		expect(toUpperBody.some((span) => span < face - sameFramingPixels && span > upperBody + sameFramingPixels)).toBe(true);

		look.step.frame(figureFraming.shoulders);
		const toShoulders = await eyeSpansUntil(watch, canvas, (span) => span >= shoulders - sameFramingPixels);
		expect(toShoulders.some((span) => span > upperBody + sameFramingPixels && span < shoulders - sameFramingPixels)).toBe(true);
	});

	it('gives a figure the facts said while it loaded: it speaks with the mood and the timed sounds, then thinks and then listens', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const voice = await voices.start();
		drawNear(chinPoseShare);
		const look = showLooks([figureLookOf]);
		look.step.think(true);
		look.step.listen(speakerAt(farRight, level));
		look.step.speak({ voice: voice.output, mood: figureMood.angry, sounds: voice.sounds });
		await look.reported(shown(figureLookOf));
		const canvas = look.canvas();
		const features = () => watch.featuresNow(canvas);

		await mouthFollows(watch, canvas, voice);
		voice.seek(insideA);
		const moody = await features();
		look.step.speak({ voice: voice.output, sounds: voice.sounds });
		await vi.waitFor(async () => expect(faceDifference(await features(), moody)).toBeGreaterThanOrEqual(shownFaceDifference), { timeout: 30_000 });
		const speakingNose = centreOf((await features()).nose);

		look.step.speak(null);
		await vi.waitFor(async () => expect(centreOf((await features()).nose).x).toBeLessThan(speakingNose.x - turnedPixels), { timeout: 30_000 });
		look.step.think(false);
		await vi.waitFor(async () => expect(centreOf((await features()).nose).x).toBeGreaterThan(speakingNose.x + turnedPixels), { timeout: 30_000 });
	});

	it('drops a gesture made while the figure loads and plays one made on the figure', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const look = showLooks([figureLookOf]);
		look.step.gesture(figureGesture.wave);
		await look.reported(shown(figureLookOf));
		const resting = await watch.featuresNow(look.canvas());

		expect(await raisedWithin(watch, look.canvas(), resting, 2)).toBe(false);
		look.step.gesture(figureGesture.wave);
		expect(await raisedWithin(watch, look.canvas(), resting, 1.5)).toBe(true);
	});

	it.each<[string, Answer]>([
		['rejects', 'offline'],
		['answers 404', 404]
	])('ends as unloaded when the file request %s, with no canvas, and aborts the clip and room fetches still pending', async (_, answer) => {
		const network = scriptFetch({ [figurePath]: answer, [clipPath]: 'never', [roomPath]: 'never' });
		const added: Node[] = [];
		const lookWithAll: FigureLook = { ...figureLookOf, gestures: { wave: clipPath }, room: roomPath };
		const look = showLooks([lookWithAll]);
		new MutationObserver((changes) => added.push(...changes.flatMap((change) => [...change.addedNodes]))).observe(look.host, { childList: true });

		await look.reported(ended(lookWithAll, 'unloaded'), none);

		expect(added).toEqual([]);
		expect(network.aborted(clipPath)).toBe(true);
		expect(network.aborted(roomPath)).toBe(true);
	});

	/** How each ending is made to happen, with the bytes the look's path answers and what the test does once the look is being tried. */
	const endings: Record<string, { bytes: Uint8Array; slow?: boolean; reason: Extract<LookReport, { state: 'ended' }>['reason']; wasShown?: boolean; act?: (look: ReturnType<typeof showLooks>) => Promise<void> }> = {
		'bytes the check refuses': { bytes: new Uint8Array(4), reason: 'refused' },
		'a context lost after it was shown': {
			bytes: buildConformantVrm(),
			reason: 'lost',
			wasShown: true,
			act: async (look) => {
				await look.reported(shown(figureLookOf));
				loseContext(look.canvas());
			}
		},
		'frames too slow to keep': { bytes: buildConformantVrm(), slow: true, reason: 'slow', wasShown: true },
		'a context lost while it mounts': {
			bytes: buildConformantVrm(),
			reason: 'lost',
			act: async (look) => void loseContext(await elementAppears(look.host, 'canvas'))
		}
	};

	it.each(Object.keys(endings))('ends on %s, with its canvas gone before it is reported', async (name) => {
		const { bytes, slow, reason, wasShown, act } = endings[name]!;
		if (slow) {
			watch.end();
			watch = startFigureWatch(true);
		}
		scriptFetch({ [figurePath]: bytes });
		let canvasesAtEnd: number | undefined;
		let canvas: HTMLCanvasElement | undefined;
		const look = showLooks([figureLookOf], (report, host) => {
			if (report.state === 'shown') canvas = host.querySelector('canvas')!;
			if (report.state === 'ended') canvasesAtEnd = host.childElementCount;
		});
		await act?.(look);

		await vi.waitFor(() => expect(look.reports.slice(-2)).toEqual([ended(figureLookOf, reason, wasShown), none]), { timeout: 30_000 });

		expect(canvasesAtEnd).toBe(0);
		if (slow) expect(canvas!.getContext('webgl2')!.isContextLost()).toBe(true);
	});

	it('draws the next look on a fresh canvas once the first is refused, and the host holds one', async () => {
		scriptFetch({ [figurePath]: new Uint8Array(4), [secondPath]: buildConformantVrm() });
		const second: FigureLook = { kind: 'figure', path: secondPath };
		const look = showLooks([figureLookOf, second]);
		const first = await elementAppears(look.host, 'canvas');

		await look.reported(ended(figureLookOf, 'refused'), shown(second));

		expect(look.host.childElementCount).toBe(1);
		expect(look.canvas()).not.toBe(first);
	});

	it.each<[string, Answer, boolean]>([
		['plays the persona clip that answers', buildArmUpClip(6), true],
		['plays figure own gesture when the clip answers 404', 404, false],
		['plays figure own gesture when the check refuses the clip', new Uint8Array(32), false]
	])('%s', async (_, clip, persona) => {
		scriptFetch({ [figurePath]: buildConformantVrm(), [clipPath]: clip });
		const lookWithClip: FigureLook = { ...figureLookOf, gestures: { wave: clipPath } };
		const look = showLooks([lookWithClip]);
		await look.reported(shown(lookWithClip));
		const resting = await featuresAfter(watch, look.canvas(), 0.5);

		look.step.gesture(figureGesture.wave);

		expect(await raisedWithin(watch, look.canvas(), resting, 1.5)).toBe(true);
		expect(isRaised(await featuresAfter(watch, look.canvas(), 3), resting)).toBe(persona);
	});

	it('mounts the figure 10 s after the look was tried, not before, without a clip that never answers, and aborts its fetch', async () => {
		const network = scriptFetch({ [figurePath]: buildConformantVrm(), [clipPath]: 'never' });
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const lookWithClip: FigureLook = { ...figureLookOf, gestures: { wave: clipPath } };
		const look = showLooks([lookWithClip]);
		const appeared = elementAppears(look.host, 'canvas');
		await Promise.resolve();
		expect(network.requested(clipPath)).toBe(true);

		vi.advanceTimersByTime(9_999);
		for (let frame = 0; frame < 10; frame++) await nextFrame();
		expect(look.host.childElementCount).toBe(0);
		expect(network.aborted(clipPath)).toBe(false);

		vi.advanceTimersByTime(1);
		await appeared;
		expect(network.aborted(clipPath)).toBe(true);
		vi.useRealTimers();
		await look.reported(shown(lookWithClip));
		const resting = await watch.featuresNow(look.canvas());
		look.step.gesture(figureGesture.wave);
		expect(await raisedWithin(watch, look.canvas(), resting, 1.5)).toBe(true);
	});

	it('requests nothing for a gesture entry whose path is undefined, and shows the figure', async () => {
		const network = scriptFetch({ [figurePath]: buildConformantVrm(), undefined: 404 });
		const lookWithoutClip: FigureLook = { ...figureLookOf, gestures: { wave: undefined } };
		const look = showLooks([lookWithoutClip]);

		await look.reported(shown(lookWithoutClip));

		expect(network.requested('undefined')).toBe(false);
	});

	/** Waits until the picture of `canvas` shows the room's colour where the figure never covers it. */
	async function roomShows(canvas: HTMLCanvasElement): Promise<void> {
		await vi.waitFor(async () => expect(isGreen(edgeOf(await watch.pictureOfNextFrame(canvas)))).toBe(true), { timeout: 30_000 });
	}

	it.each<[string, (look: ReturnType<typeof showLooks>, room: ReturnType<typeof heldAnswer>) => Promise<void>]>([
		['there at the mount', async (look, room) => {
			room.answer(buildColouredRoomGlb(green));
			await look.reported(shown(lookWithRoom));
		}],
		['that arrives while the figure mounts', async (look, room) => {
			await elementAppears(look.host, 'canvas');
			room.answer(buildColouredRoomGlb(green));
			await look.reported(shown(lookWithRoom));
		}],
		['that arrives after the figure is shown', async (look, room) => {
			await look.reported(shown(lookWithRoom));
			const bare = await watch.pictureOfNextFrame(look.canvas());
			expect(isTransparent(edgeOf(bare))).toBe(true);
			room.answer(buildColouredRoomGlb(green));
		}]
	])('shows the room %s behind the figure', async (_, arrive) => {
		const room = heldAnswer();
		scriptFetch({ [figurePath]: buildConformantVrm(), [roomPath]: room.bytes });
		const look = showLooks([lookWithRoom]);

		await arrive(look, room);

		await roomShows(look.canvas());
		expect(look.reports).toEqual([shown(lookWithRoom)]);
	});

	it('shows no room, and reports nothing for it, when the room fails', async () => {
		const network = scriptFetch({ [figurePath]: buildConformantVrm(), [roomPath]: 404 });
		const look = showLooks([lookWithRoom]);
		await look.reported(shown(lookWithRoom));

		expect(isTransparent(edgeOf(await watch.pictureOfNextFrame(look.canvas())))).toBe(true);
		expect(network.requested(roomPath)).toBe(true);
		expect(look.reports).toEqual([shown(lookWithRoom)]);
	});

	it('asks for its file, clips and room with the page cookies going to its own origin only', async () => {
		const network = scriptFetch({ [figurePath]: 'never', [clipPath]: 'never', [roomPath]: 'never' });
		showLooks([{ ...figureLookOf, gestures: { wave: clipPath }, room: roomPath }]);
		await vi.waitFor(() => expect(network.requested(clipPath)).toBe(true));

		expect([figurePath, clipPath, roomPath].map((path) => network.credentials(path))).toEqual(['same-origin', 'same-origin', 'same-origin']);
	});

	it('keeps waiting for a file that never answers, however long, and reports nothing', async () => {
		const network = scriptFetch({ [figurePath]: 'never' });
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const look = showLooks([figureLookOf]);
		await Promise.resolve();
		expect(network.requested(figurePath)).toBe(true);

		vi.advanceTimersByTime(60 * 60 * 1000);
		vi.useRealTimers();
		await nextFrame();

		expect(network.aborted(figurePath)).toBe(false);
		expect(look.reports).toEqual([]);
	});

	it('stops the fetches and leaves no canvas when disposed while the file is fetched', async () => {
		const network = scriptFetch({ [figurePath]: 'never', [clipPath]: 'never', [roomPath]: 'never' });
		const look = showLooks([{ ...figureLookOf, gestures: { wave: clipPath }, room: roomPath }]);
		await vi.waitFor(() => expect(network.requested(clipPath)).toBe(true));

		look.step.dispose();

		expect([figurePath, clipPath, roomPath].map((path) => network.aborted(path))).toEqual([true, true, true]);
		expect(look.host.childElementCount).toBe(0);
		await nextFrame();
		expect(look.reports).toEqual([]);
	});

	it('mounts nothing when disposed while the drawing code loads', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		let finishLoad!: () => void;
		const loaded = new Promise<void>((resolve) => (finishLoad = resolve));
		const load: DrawingLoad = async () => {
			await loaded;
			return loadDrawing();
		};
		const host = appendLookHost();
		const reports: LookReport[] = [];
		const startFigure = figureLookWith(load);
		const start: LookStart = (at, look, facts, tell, returning) => {
			if (look.kind !== 'figure') throw new Error('this step is given a figure look alone');
			return startFigure(at, look, facts, tell, returning);
		};
		const step = runLooks(start, host, [figureLookOf], (report) => void reports.push(report), Math.random);
		for (let frame = 0; frame < 5; frame++) await nextFrame();

		step.dispose();
		finishLoad();
		for (let frame = 0; frame < 5; frame++) await nextFrame();

		expect(host.childElementCount).toBe(0);
		expect(reports).toEqual([]);
	});

	it('takes the canvas out at once when disposed while the figure mounts, and frees the figure once it is there', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const look = showLooks([figureLookOf]);
		const canvas = await elementAppears(look.host, 'canvas');

		look.step.dispose();

		expect(look.host.childElementCount).toBe(0);
		await vi.waitFor(() => expect(canvas.getContext('webgl2')!.isContextLost()).toBe(true), { timeout: 30_000 });
		expect(look.reports).toEqual([]);
	});

	it('takes the canvas out and frees the figure when disposed while it is shown', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const look = showLooks([figureLookOf]);
		await look.reported(shown(figureLookOf));
		const canvas = look.canvas();

		look.step.dispose();

		expect(look.host.childElementCount).toBe(0);
		expect(canvas.getContext('webgl2')!.isContextLost()).toBe(true);
		expect(look.reports).toEqual([shown(figureLookOf)]);
	});

	describe('a figure look that was too slow', () => {
		const goodMilliseconds = 50;
		const slowMilliseconds = 60;
		/** The good frames that prove a new figure: the 39 that fill the window the guard judges, then 5 s of judged ones. */
		const provingFrames = 139;
		/** The longest first wait: a minute times 1.25. */
		const firstWaitMilliseconds = 75_000;
		let clock: FrameClock;

		beforeEach(() => {
			watch.end();
			clock = fakeFrameClock();
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		});

		afterEach(() => {
			steps.splice(0).forEach((step) => step.dispose());
			clock.restore();
			restorePageVisibility();
		});

		const runFrames = (count: number, milliseconds = goodMilliseconds) => {
			for (let frame = 0; frame < count; frame++) clock.advance(milliseconds);
		};

		const endedSlow = [shown(figureLookOf), ended(figureLookOf, 'slow', true), none];

		/** A step whose figure was shown and then ended with `slow`, so that it waits for its return. */
		async function waitingForReturn(onReport: (report: LookReport, host: HTMLElement, step: LookHandle) => void = () => {}) {
			const look = showReported([figureLookOf], onReport);
			steps.push(look.step);
			await look.reported(shown(figureLookOf));
			await loopStarted(look.canvas());
			runFrames(40, slowMilliseconds);
			await look.reported(...endedSlow);
			return look;
		}

		/** The canvas the return adds once its wait is over. */
		async function returnCanvas(look: ReturnType<typeof showReported>) {
			const appeared = elementAppears(look.host, 'canvas');
			await vi.advanceTimersByTimeAsync(firstWaitMilliseconds);
			return appeared;
		}

		/** The canvas of the return once its figure is mounted and draws. */
		async function drawingReturn(look: ReturnType<typeof showReported>) {
			const canvas = await returnCanvas(look);
			await vi.waitFor(() => expect(clock.pending).toBe(1), { timeout: 30_000 });
			return canvas;
		}

		it('returns unseen and is shown once it has drawn well for 5 s, in the facts said last by then', async () => {
			scriptFetch({ [figurePath]: buildConformantVrm() });
			let restingNose: number | undefined;
			const noseOf = (canvas: HTMLCanvasElement) => centreOf(spotsOf(readPixels(canvas), canvas.width, canvas.height).nose).x;
			const look = await waitingForReturn((report, host) => {
				if (report.state === 'shown') restingNose = noseOf(host.querySelector('canvas')!);
			});
			const canvas = await drawingReturn(look);
			look.step.listen(speakerAt(farRight, level));

			runFrames(provingFrames - 1);
			await nextFrame();
			expect(look.reports).toEqual(endedSlow);
			expect(isOutOfSight(canvas)).toBe(true);

			runFrames(1);
			await look.reported(...endedSlow, shown(figureLookOf));

			expect(canvas.style).toHaveLength(0);
			expect(look.host.childElementCount).toBe(1);
			await vi.waitFor(
				() => {
					runFrames(10);
					expect(noseOf(canvas)).toBeGreaterThan(restingNose! + turnedPixels);
				},
				{ timeout: 30_000 }
			);
		});

		it('keeps a return in a hidden page and goes on with its proof once the page is visible', async () => {
			scriptFetch({ [figurePath]: buildConformantVrm() });
			const look = await waitingForReturn();
			const canvas = await drawingReturn(look);

			setPageVisibility('hidden');
			await vi.waitFor(() => expect(clock.pending).toBe(0));
			clock.advance(10_000);
			await nextFrame();
			expect(look.reports).toEqual(endedSlow);
			expect(canvas.isConnected).toBe(true);
			setPageVisibility('visible');
			await vi.waitFor(() => expect(clock.pending).toBe(1));
			runFrames(provingFrames);

			await look.reported(...endedSlow, shown(figureLookOf));
		});

		it('takes a return that is slow again out unseen, frees it, tells nothing and returns later', async () => {
			scriptFetch({ [figurePath]: buildConformantVrm() });
			const look = await waitingForReturn();
			const canvas = await drawingReturn(look);
			const context = canvas.getContext('webgl2')!;

			runFrames(40, slowMilliseconds);

			expect(look.host.childElementCount).toBe(0);
			expect(context.isContextLost()).toBe(true);
			expect(isOutOfSight(canvas)).toBe(true);
			const second = elementAppears(look.host, 'canvas');
			await vi.advanceTimersByTimeAsync(2 * firstWaitMilliseconds);
			await second;
			expect(look.reports).toEqual(endedSlow);
		});

		it.each(['its file is fetched', 'it mounts', 'it is proving'])('stops a return disposed while %s: its canvas leaves and nothing is told', async (stage) => {
			const figureBytes = buildConformantVrm();
			let requests = 0;
			const network = scriptFetch({
				[figurePath]: () => (stage === 'its file is fetched' && ++requests > 1 ? new Promise<Response>(() => {}) : new Response(figureBytes.slice()))
			});
			const look = await waitingForReturn();
			let canvas: HTMLCanvasElement | undefined;
			if (stage === 'its file is fetched') {
				await vi.advanceTimersByTimeAsync(firstWaitMilliseconds);
				expect(requests).toBe(2);
			}
			else if (stage === 'it mounts') canvas = await returnCanvas(look);
			else {
				canvas = await drawingReturn(look);
				runFrames(provingFrames / 2);
			}

			look.step.dispose();

			expect(look.host.childElementCount).toBe(0);
			if (canvas === undefined) expect(network.aborted(figurePath)).toBe(true);
			else await vi.waitFor(() => expect(canvas.getContext('webgl2')!.isContextLost()).toBe(true), { timeout: 30_000 });
			runFrames(provingFrames);
			await nextFrame();
			expect(clock.pending).toBe(0);
			expect(look.reports).toEqual(endedSlow);
		});

		it('asks for no further frame once the app disposes in the report that shows the return', async () => {
			scriptFetch({ [figurePath]: buildConformantVrm() });
			let returnShown = false;
			const look = await waitingForReturn((report, _, step) => {
				if (report.state !== 'shown') return;
				if (returnShown) step.dispose();
				returnShown = true;
			});
			await drawingReturn(look);

			runFrames(provingFrames);
			await look.reported(...endedSlow, shown(figureLookOf));

			expect(look.host.childElementCount).toBe(0);
			// A frame asked for once may still be pending; a loop that goes on would ask for the next one in every frame.
			await vi.waitFor(() => {
				runFrames(1);
				expect(clock.pending).toBe(0);
			});
		});
	});

	it('hands an error onReport throws to the window and reports the next', async () => {
		scriptFetch({ [figurePath]: new Uint8Array(4), [secondPath]: buildConformantVrm() });
		const second: FigureLook = { kind: 'figure', path: secondPath };
		const thrown = new Error('the app failed');
		const { reported, stop } = collectWindowErrors();
		try {
			const look = showLooks([figureLookOf, second], () => {
				throw thrown;
			});

			await look.reported(ended(figureLookOf, 'refused'), shown(second));

			expect(reported).toEqual([thrown, thrown]);
		} finally {
			stop();
		}
	});

	it('reads onReport once, so a later change to the app options changes nothing', async () => {
		const heard: string[] = [];
		const options = { onReport: (report: LookReport) => void heard.push(`first ${report.state}`) };
		steps.push(show(appendLookHost(), [], options));
		options.onReport = (report) => void heard.push(`second ${report.state}`);

		await vi.waitFor(() => expect(heard).toHaveLength(1));

		expect(heard).toEqual(['first none']);
	});
});
