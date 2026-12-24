import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activatePage, appendLookHost, elementAppears, mouthRows, nextFrame, removeLookHosts, restorePageVisibility, sameFramingPixels, setPageVisibility } from '../tests/browserCanvas.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { eyeSpanMountedIn, eyeSpanNow, startFigureWatch, type FigureWatch } from '../tests/figureWatch.js';
import { scriptFetch, type Answer, type LookNetwork, type Route } from '../tests/lookNetwork.js';
import { openedRows, swayRows } from '../tests/mouthReader.js';
import { syntheticSequence, type SyntheticSequence } from '../tests/syntheticVoice.js';
import { audible, ended, heldRoute, showReported, shown, soundEnabled, videoSession, type VideoSession } from '../tests/videoRoute.js';
import { figureMood, mouthShape } from './expressions.js';
import { figureLookWith, loadDrawing } from './figureLook.js';
import { figureFraming } from './framings.js';
import type { FigureLook, Look, LookHandle, LookReport, VideoLook } from './lookOptions.js';
import { runLooks } from './lookStep.js';
import { preload } from './look.js';
import type { SpokenSound } from './mountOptions.js';
import { loadWatch, videoLookWith, type WatchLoad } from './videoLook.js';

const figure: FigureLook = { kind: 'figure', path: '/looks/figure.vrm' };
const sounds: readonly SpokenSound[] = ['a', 'm'].map((ipa, index) => ({ ipa, start: index * 100, end: (index + 1) * 100 }));

const figureFile: Route = () => new Response(buildConformantVrm().slice());

describe('a video look through show', { timeout: 60_000 }, () => {
	const steps: LookHandle[] = [];
	const sessions: VideoSession[] = [];

	// An unmuted video plays only in a page somebody has clicked in, and the files of this instance share the page.
	beforeEach(activatePage);

	afterEach(() => {
		steps.splice(0).forEach((step) => step.dispose());
		sessions.splice(0).forEach((session) => session.close());
		vi.useRealTimers();
		restorePageVisibility();
		removeLookHosts();
	});

	function openSession(path?: string): VideoSession {
		const session = videoSession(path);
		sessions.push(session);
		return session;
	}

	/** A session with its route and the figure's file scripted, the routes replaced by those of `answers`. */
	function scripted(answers: Readonly<Record<string, Answer>> = {}): { session: VideoSession; network: LookNetwork } {
		const session = openSession();
		const network = scriptFetch({ [figure.path]: figureFile, [session.look.path]: session.route, ...answers });
		return { session, network };
	}

	function showLooks(looks: readonly Look[], onReport?: Parameters<typeof showReported>[1]) {
		const look = showReported(looks, onReport);
		steps.push(look.step);
		return look;
	}

	/** A step with the figure shown, ready for an order. */
	async function figureShown(onReport?: Parameters<typeof showReported>[1]) {
		const look = showLooks([figure], onReport);
		await look.reported(shown(figure));
		return look;
	}

	it('loads a video ordered ahead of the shown figure unseen beside it, and replaces the figure at its first picture, silent until then', async () => {
		const held = heldRoute((...request) => session.route(...request));
		const session = openSession();
		scriptFetch({ [figure.path]: figureFile, [session.look.path]: held.route });
		const atShown: unknown[] = [];
		const look = await figureShown((report, host) => {
			if (report.state !== 'shown' || report.look !== session.look) return;
			const video = host.querySelector('video')!;
			atShown.push({ canvases: host.querySelectorAll('canvas').length, soundEnabled: soundEnabled(video), inlineStyle: video.style.length });
		});
		const canvas = look.host.querySelector('canvas')!;
		const canvasBox = canvas.getBoundingClientRect();
		const hostBox = look.host.getBoundingClientRect();
		const appeared = elementAppears(look.host, 'video');

		look.step.order([session.look, figure]);
		const video = await appeared;
		await nextFrame();

		expect([video.style.opacity, video.style.position]).toEqual(['0', 'absolute']);
		expect(canvas.getBoundingClientRect()).toEqual(canvasBox);
		expect(look.host.getBoundingClientRect()).toEqual(hostBox);
		expect([look.host.scrollWidth, look.host.scrollHeight]).toEqual([look.host.clientWidth, look.host.clientHeight]);
		expect(look.reports).toEqual([shown(figure)]);
		held.open();
		await look.reported(shown(figure), shown(session.look));
		expect(atShown).toEqual([{ canvases: 0, soundEnabled: false, inlineStyle: 0 }]);
		await vi.waitFor(() => expect(audible(video)).toBe(true));
		expect(look.elements()).toEqual(['VIDEO']);
	});

	it('shows the figure behind a video while it loads, and the video once it has drawn', async () => {
		const session = openSession();
		const held = heldRoute(session.route);
		scriptFetch({ [figure.path]: figureFile, [session.look.path]: held.route });

		const look = showLooks([session.look, figure]);
		await look.reported(shown(figure));
		held.open();
		await look.reported(shown(figure), shown(session.look));

		expect(look.elements()).toEqual(['VIDEO']);
	});

	it.each<[string, Answer]>([
		['the route refuses', 503],
		['the route cannot be reached', 'offline']
	])('ends as closed when %s, and leaves the shown figure', async (_, answer) => {
		const session = openSession();
		scriptFetch({ [figure.path]: figureFile, [session.look.path]: answer });
		const look = await figureShown();
		const canvas = look.host.querySelector('canvas');

		look.step.order([session.look, figure]);
		await look.reported(shown(figure), ended(session.look, 'closed'));

		expect([...look.host.children]).toEqual([canvas]);
	});

	it('drops a video ordered behind the shown figure again, deletes its viewer once the route has answered, and tries it at a later order', async () => {
		const session = openSession();
		const held = heldRoute(session.route);
		const network = scriptFetch({ [figure.path]: figureFile, [session.look.path]: held.route });
		const look = await figureShown();
		look.step.order([session.look, figure]);
		await vi.waitFor(() => expect(network.requested(session.look.path)).toBe(true));

		look.step.order([figure, session.look]);
		await vi.waitFor(() => expect(look.elements()).toEqual(['CANVAS']));
		held.open();

		await vi.waitFor(() => expect(session.deleted()).toBe(1));
		expect(look.reports).toEqual([shown(figure)]);
		look.step.order([session.look, figure]);
		await look.reported(shown(figure), shown(session.look));
	});

	it('keeps the video audible while the figure ordered ahead of it mounts unseen beside it, and deletes its viewer at the change', async () => {
		const { session } = scripted();
		const atShown: string[][] = [];
		const look = showLooks([session.look], (report, host) => {
			if (report.state === 'shown' && report.look === figure) atShown.push([...host.children].map((child) => child.tagName));
		});
		await look.reported(shown(session.look));
		const video = look.video();
		await vi.waitFor(() => expect(audible(video)).toBe(true));
		const videoBox = video.getBoundingClientRect();
		const appeared = elementAppears(look.host, 'canvas');

		look.step.order([figure, session.look]);
		const canvas = await appeared;

		expect(canvas.style.opacity).toBe('0');
		expect(video.getBoundingClientRect()).toEqual(videoBox);
		expect([look.host.scrollWidth, look.host.scrollHeight]).toEqual([look.host.clientWidth, look.host.clientHeight]);
		expect(audible(video)).toBe(true);
		await look.reported(shown(session.look), shown(figure));
		expect(atShown).toEqual([['CANVAS']]);
		expect(canvas.style).toHaveLength(0);
		await vi.waitFor(() => expect(session.deleted()).toBe(1));
	});

	it('takes a video the service closes out before it reports it, and tries the replaced figure again', async () => {
		const { session } = scripted();
		const atEnd: number[] = [];
		const look = await figureShown((report, host) => {
			if (report.state === 'ended') atEnd.push(host.querySelectorAll('video').length);
		});
		look.step.order([session.look, figure]);
		await look.reported(shown(figure), shown(session.look));

		session.close();

		await look.reported(shown(figure), shown(session.look), ended(session.look, 'closed', true), shown(figure));
		expect(atEnd).toEqual([0]);
		expect(look.elements()).toEqual(['CANVAS']);
	});

	it('shows the video that loads beside the shown one when that one ends, in its own element', async () => {
		const first = openSession('/looks/video');
		const next = openSession('/looks/next-video');
		const held = heldRoute(next.route);
		scriptFetch({ [first.look.path]: first.route, [next.look.path]: held.route });
		const look = showLooks([first.look]);
		await look.reported(shown(first.look));
		const appeared = elementAppears(look.host, 'video');
		look.step.order([next.look, first.look]);
		const nextVideo = await appeared;

		first.close();
		await look.reported(shown(first.look), ended(first.look, 'closed', true));

		expect([...look.host.children]).toEqual([nextVideo]);
		held.open();
		await look.reported(shown(first.look), ended(first.look, 'closed', true), shown(next.look));
		expect([...look.host.children]).toEqual([nextVideo]);
	});

	it.each<[string, (look: ReturnType<typeof showLooks>, appeared: Promise<HTMLVideoElement>) => Promise<void>]>([
		['before the step has tried it', async (look) => look.step.mute(true)],
		[
			'while the video loads',
			async (look, appeared) => {
				await appeared;
				look.step.mute(true);
			}
		]
	])('is silent from its first sound when muted %s', async (_, mute) => {
		const { session } = scripted();
		const look = showLooks([session.look]);
		await mute(look, elementAppears(look.host, 'video'));

		await look.reported(shown(session.look));

		await vi.waitFor(() => expect(soundEnabled(look.video())).toBe(true));
		expect([look.video().muted, look.video().paused]).toEqual([true, false]);
	});

	it('is silent from its first sound when muted inside shown, and a video that replaces it is muted too', async () => {
		const session = openSession();
		const next = openSession('/looks/next-video');
		scriptFetch({ [session.look.path]: session.route, [next.look.path]: next.route });
		const atSound: boolean[] = [];
		const look = showLooks([session.look], (report, _, step) => {
			if (report.state === 'shown') step.mute(true);
		});
		await look.reported(shown(session.look));
		await vi.waitFor(() => expect(soundEnabled(look.video())).toBe(true));
		atSound.push(look.video().muted);

		look.step.order([next.look]);
		await look.reported(shown(session.look), shown(next.look));
		await vi.waitFor(() => expect(soundEnabled(look.video())).toBe(true));
		atSound.push(look.video().muted);

		expect(atSound).toEqual([true, true]);
	});

	it('is heard and silenced by mute while it plays, with the picture running on and no report', async () => {
		const { session } = scripted();
		const look = showLooks([session.look]);
		look.step.mute(true);
		await look.reported(shown(session.look));
		const video = look.video();
		const pauses: Event[] = [];
		video.addEventListener('pause', (event) => pauses.push(event));
		await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(0));
		const time = video.currentTime;

		look.step.mute(false);
		await vi.waitFor(() => expect(audible(video)).toBe(true));
		look.step.mute(true);
		expect(audible(video)).toBe(false);
		look.step.mute(false);
		await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(time + 0.5));

		expect([audible(video), video.paused, pauses.length]).toEqual([true, false, 0]);
		expect(look.reports).toEqual([shown(session.look)]);
	});

	it.each<[string, boolean]>([
		['plays again, when a muted video that something else paused is unmuted', true],
		['stays paused, with nothing reported, when something else paused it and nobody unmutes it', false]
	])('%s', async (_, unmute) => {
		const { session } = scripted();
		const look = showLooks([session.look]);
		look.step.mute(true);
		await look.reported(shown(session.look));
		const video = look.video();
		video.pause();

		if (unmute) look.step.mute(false);
		for (let frame = 0; frame < 10; frame++) await nextFrame();

		expect(video.paused).toBe(!unmute);
		expect(look.reports).toEqual([shown(session.look)]);
	});

	it('ends as closed once the start limit of watch has passed, with no timer of its own', async () => {
		const session = openSession();
		scriptFetch({ [session.look.path]: 'never' });
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const look = showLooks([session.look]);
		await Promise.resolve();
		await vi.dynamicImportSettled();
		await vi.waitFor(() => expect(look.elements()).toEqual(['VIDEO']));
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(60_000);

		await look.reported(ended(session.look, 'closed'), { state: 'none' });
		expect(look.elements()).toEqual([]);
	});

	it('leaves the shown video and reports nothing while the page is hidden', async () => {
		const { session } = scripted();
		const look = showLooks([session.look]);
		await look.reported(shown(session.look));

		setPageVisibility('hidden');
		for (let frame = 0; frame < 10; frame++) await nextFrame();

		expect(look.reports).toEqual([shown(session.look)]);
		expect(look.elements()).toEqual(['VIDEO']);
	});

	/** When each dispose happens, with the looks shown before it: it returns once the step is disposed. */
	const disposals: Record<string, (session: VideoSession, held: ReturnType<typeof heldRoute>, network: LookNetwork) => Promise<ReturnType<typeof showLooks>>> = {
		'before the route has answered': async (session, held, network) => {
			const look = showLooks([session.look]);
			await vi.waitFor(() => expect(network.requested(session.look.path)).toBe(true));
			look.step.dispose();
			held.open();
			return look;
		},
		'while the video loads unseen beside the figure': async (session, held, network) => {
			const look = await figureShown();
			look.step.order([session.look, figure]);
			await vi.waitFor(() => expect(network.requested(session.look.path)).toBe(true));
			look.step.dispose();
			held.open();
			return look;
		},
		'inside shown': async (session, held) => {
			held.open();
			const look = showLooks([session.look], (report, _, step) => {
				if (report.state === 'shown') step.dispose();
			});
			await look.reported(shown(session.look));
			return look;
		},
		'while the video is shown': async (session, held) => {
			held.open();
			const look = showLooks([session.look]);
			await look.reported(shown(session.look));
			look.step.dispose();
			return look;
		}
	};

	it.each(Object.keys(disposals))('leaves the host empty, reports nothing more and deletes the viewer when disposed %s', async (name) => {
		const session = openSession();
		const held = heldRoute(session.route);
		const network = scriptFetch({ [figure.path]: figureFile, [session.look.path]: held.route });

		const look = await disposals[name]!(session, held, network);
		const told = [...look.reports];

		expect(look.elements()).toEqual([]);
		await vi.waitFor(() => expect(session.deleted()).toBe(1));
		expect(look.reports).toEqual(told);
	});

	/** A step over `looks` whose video looks load video's package with `load`. */
	function stepLoadingWith(load: WatchLoad, looks: readonly Look[]) {
		const host = appendLookHost();
		const reports: LookReport[] = [];
		const startFigure = figureLookWith(loadDrawing);
		const startVideo = videoLookWith(load);
		const step = runLooks(
			(at, look, facts, tell) => (look.kind === 'video' ? startVideo(at, look, facts, tell) : startFigure(at, look, facts, tell)),
			host,
			looks,
			(report) => void reports.push(report)
		);
		steps.push(step);
		return { host, step, reports };
	}

	it('asks for no viewer and adds nothing when disposed while the video package loads', async () => {
		const { session, network } = scripted();
		let finishLoad!: () => void;
		const loaded = new Promise<void>((resolve) => (finishLoad = resolve));
		const look = stepLoadingWith(async () => {
			await loaded;
			return loadWatch();
		}, [session.look]);
		await nextFrame();

		look.step.dispose();
		finishLoad();
		for (let frame = 0; frame < 5; frame++) await nextFrame();

		expect(network.requested(session.look.path)).toBe(false);
		expect(look.host.childElementCount).toBe(0);
		expect(look.reports).toEqual([]);
	});

	it('hands watch the host, the path and the servers of the look, a credential included', async () => {
		const { session } = scripted();
		const relay = { urls: 'turn:127.0.0.1:3478', username: 'made-up-user', credential: 'made-up-credential' };
		const relayed: VideoLook = { ...session.look, iceServers: [relay] };
		const handed: Parameters<Awaited<ReturnType<WatchLoad>>['watch']>[] = [];
		const look = stepLoadingWith(async () => {
			const { watch } = await loadWatch();
			return {
				watch: (...call) => {
					handed.push(call);
					return watch(...call);
				}
			};
		}, [relayed]);

		await vi.waitFor(() => expect(handed).toEqual([[look.host, relayed.path, [relay], expect.any(Function)]]));
	});

	it('ends as unloaded when the video package does not come, and the figure behind it stands in', async () => {
		const { session } = scripted();
		const look = stepLoadingWith(() => Promise.reject(new Error('no such module')), [session.look, figure]);

		await vi.waitFor(() => expect(look.reports).toEqual([ended(session.look, 'unloaded'), shown(figure)]), { timeout: 30_000 });
	});

	it('loads the video package ahead of the first video look', async () => {
		preload('video');
		const { session } = scripted();

		await showLooks([session.look]).reported(shown(session.look));
	});

	describe('over a figure that speaks', () => {
		let watch: FigureWatch;
		const contexts: AudioContext[] = [];
		const voices: SyntheticSequence[] = [];

		beforeEach(() => {
			watch = startFigureWatch();
		});

		afterEach(async () => {
			voices.splice(0).forEach((voice) => voice.stop());
			watch.end();
			await Promise.all(contexts.splice(0).map((context) => context.close()));
		});

		it('hands the figure that follows a video the sentence under way, with its sounds, in the framing kept', async () => {
			const context = new AudioContext();
			contexts.push(context);
			await context.resume();
			const voice = syntheticSequence(context, mouthShape.aa, sounds);
			voices.push(voice);
			const face = await eyeSpanMountedIn(watch, figureFraming.face);
			const { session } = scripted();
			const look = showLooks([session.look, figure], (report, host) => {
				if (report.state === 'shown' && report.look === figure) watch.watchCanvas(host.querySelector('canvas')!);
			});
			await vi.waitFor(() => expect(look.reports.at(-1)).toEqual(shown(session.look)), { timeout: 30_000 });
			look.step.frame(figureFraming.face);
			look.step.speak({ voice: voice.output, mood: figureMood.happy, sounds: voice.sounds });

			session.close();
			await vi.waitFor(() => expect(look.reports.at(-1)).toEqual(shown(figure)), { timeout: 30_000 });
			const canvas = look.host.querySelector('canvas')!;
			const rowsAt = async (milliseconds: number) => {
				voice.seek(milliseconds);
				await watch.featuresNow(canvas);
				return mouthRows(await watch.featuresNow(canvas));
			};

			await vi.waitFor(async () => expect((await rowsAt(50)) - (await rowsAt(150))).toBeGreaterThanOrEqual(openedRows - swayRows), { timeout: 30_000 });
			expect(Math.abs((await eyeSpanNow(watch, canvas)) - face)).toBeLessThanOrEqual(sameFramingPixels);
		});
	});
});
