import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import {
	activatePage,
	centreOf,
	collectWindowErrors,
	edgeOf,
	eyeSpan,
	faceDifference,
	green,
	isGreen,
	isRaised,
	isTransparent,
	loseContext,
	mouthRows,
	nextFrame,
	readPixels,
	removeSpeakers,
	sameFramingPixels,
	speakerAt,
	spotsOf
} from '../tests/browserCanvas.js';
import { buildArmUpClip } from '../tests/clipFixtures.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { chinPoseShare, drawNear, eyeSpanMountedIn, eyeSpansUntil, featuresAfter, loopStarted, raisedWithin, startFigureWatch, type FigureWatch } from '../tests/figureWatch.js';
import { heldAnswer, scriptFetch, type Answer } from '../tests/lookNetwork.js';
import { openedRows, swayRows } from '../tests/mouthReader.js';
import { buildColouredRoomGlb } from '../tests/roomBuilder.js';
import { syntheticSequence, type SyntheticSequence } from '../tests/syntheticVoice.js';
import { figureMood, mouthShape } from './expressions.js';
import { figureLookWith, loadDrawing, type DrawingLoad } from './figureLook.js';
import { figureFraming } from './framings.js';
import { figureGesture } from './gestures.js';
import type { FigureLook, LookHandle, LookReport } from './lookOptions.js';
import { runLooks, type LookStart } from './lookStep.js';
import { show } from './look.js';
import type { SpokenSound } from './mountOptions.js';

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
const sounds: readonly SpokenSound[] = ['a', 'm'].map((ipa, index) => ({ ipa, start: index * 100, end: (index + 1) * 100 }));
const insideA = 50;
const insideM = 150;

/** Resolves with the next canvas added to `host`, in the task that added it, so before its figure's mount has resolved. */
function canvasAppears(host: HTMLElement): Promise<HTMLCanvasElement> {
	return new Promise((resolve) => {
		const observer = new MutationObserver((changes) => {
			const canvas = changes.flatMap((change) => [...change.addedNodes]).find((node) => node instanceof HTMLCanvasElement);
			if (canvas === undefined) return;
			observer.disconnect();
			resolve(canvas);
		});
		observer.observe(host, { childList: true });
	});
}

describe('a figure look through show', { timeout: 60_000 }, () => {
	let watch: FigureWatch;
	const hosts: HTMLElement[] = [];
	const steps: LookHandle[] = [];
	const contexts: AudioContext[] = [];
	const voices: SyntheticSequence[] = [];
	let stylesheet: HTMLStyleElement;

	beforeEach(() => {
		watch = startFigureWatch();
		stylesheet = document.head.appendChild(document.createElement('style'));
		stylesheet.textContent = '.look-host { position: relative; } .look-host > canvas { width: 200px; height: 250px; }';
	});

	afterEach(async () => {
		steps.splice(0).forEach((step) => step.dispose());
		vi.useRealTimers();
		watch.end();
		voices.splice(0).forEach((voice) => voice.stop());
		removeSpeakers();
		hosts.splice(0).forEach((host) => host.remove());
		stylesheet.remove();
		await Promise.all(contexts.splice(0).map((context) => (context.state === 'closed' ? undefined : context.close())));
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	});

	function appendHost(): HTMLElement {
		const host = document.createElement('div');
		host.className = 'look-host';
		document.body.append(host);
		hosts.push(host);
		return host;
	}

	/**
	 * A step over `looks` on a host of its own. `reports` are what it told, in order; the watch reads the canvas of each shown look from its
	 * first picture on, and `onReport` hears each report as the app would.
	 */
	function showLooks(looks: readonly FigureLook[], onReport: (report: LookReport, host: HTMLElement) => void = () => {}) {
		const host = appendHost();
		const reports: LookReport[] = [];
		const step = show(host, looks, {
			onReport: (report) => {
				reports.push(report);
				if (report.state === 'shown') watch.watchCanvas(host.querySelector('canvas')!);
				onReport(report, host);
			}
		});
		steps.push(step);
		return {
			host,
			step,
			reports,
			canvas: () => host.querySelector('canvas')!,
			/** Waits until the reports are `expected`. */
			reported: (...expected: LookReport[]) => vi.waitFor(() => expect(reports).toEqual(expected), { timeout: 30_000 })
		};
	}

	const shown = (look: FigureLook): LookReport => ({ state: 'shown', look, carriesVoice: false });
	const ended = (look: FigureLook, reason: Extract<LookReport, { state: 'ended' }>['reason'], wasShown = false): LookReport => ({ state: 'ended', look, reason, wasShown });
	const none: LookReport = { state: 'none' };

	it('draws the look into one canvas of its own in the host, with no class or style, and reports it shown', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const host = appendHost();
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
		const canvas = await canvasAppears(look.host);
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

	/** A running audio context of the page, and a voice on it whose sounds are timed. */
	async function speakingVoice(): Promise<SyntheticSequence> {
		await activatePage();
		const context = new AudioContext();
		contexts.push(context);
		await context.resume();
		const voice = syntheticSequence(context, mouthShape.aa, sounds);
		voices.push(voice);
		return voice;
	}

	it('gives a figure the facts said while it loaded: it speaks with the mood and the timed sounds, then thinks and then listens', async () => {
		scriptFetch({ [figurePath]: buildConformantVrm() });
		const voice = await speakingVoice();
		drawNear(chinPoseShare);
		const look = showLooks([figureLookOf]);
		look.step.think(true);
		look.step.listen(speakerAt(farRight, level));
		look.step.speak({ voice: voice.output, mood: figureMood.angry, sounds: voice.sounds });
		await look.reported(shown(figureLookOf));
		const canvas = look.canvas();
		const features = () => watch.featuresNow(canvas);
		const rowsAt = async (seconds: number) => {
			voice.seek(seconds);
			await features();
			return mouthRows(await features());
		};

		await vi.waitFor(async () => expect((await rowsAt(insideA)) - (await rowsAt(insideM))).toBeGreaterThanOrEqual(openedRows - swayRows), { timeout: 30_000 });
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
			act: async (look) => void loseContext(await canvasAppears(look.host))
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
		const first = await canvasAppears(look.host);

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
		const appeared = canvasAppears(look.host);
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
			await canvasAppears(look.host);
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
		const host = appendHost();
		const reports: LookReport[] = [];
		const startFigure = figureLookWith(load);
		const start: LookStart = (at, look, facts, tell) => {
			if (look.kind !== 'figure') throw new Error('this step is given a figure look alone');
			return startFigure(at, look, facts, tell);
		};
		const step = runLooks(start, host, [figureLookOf], (report) => void reports.push(report));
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
		const canvas = await canvasAppears(look.host);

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
		steps.push(show(appendHost(), [], options));
		options.onReport = (report) => void heard.push(`second ${report.state}`);

		await vi.waitFor(() => expect(heard).toHaveLength(1));

		expect(heard).toEqual(['first none']);
	});
});
