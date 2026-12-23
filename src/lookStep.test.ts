import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { figureFraming, type FigureFraming } from './framings.js';
import { figureGesture } from './gestures.js';
import type { Look, LookEnd, LookReport, VideoLook } from './lookOptions.js';
import { runLooks, type LookFacts, type LookStart } from './lookStep.js';

const lookAt = (path: string): Look => ({ kind: 'figure', path });
const videoAt = (path: string): VideoLook => ({ kind: 'video', path, iceServers: [] });
const first = lookAt('/first.vrm');
const second = lookAt('/second.vrm');
const video = videoAt('/video');
const otherVideo = videoAt('/other-video');

/** A look that does nothing and keeps nothing of what it was tried with. */
const silentAttempt = () => ({ carriesVoice: false, stop: () => {}, think: () => {}, listen: () => {}, speak: () => {}, gesture: () => {}, frame: () => {}, mute: () => {} });

/** The scripted look the step tried: what it was called with, the facts it took when it showed and the moves the test makes it make. */
function scriptedLook(look: Look, facts: LookFacts, tell: Parameters<LookStart>[3], calls: unknown[][]) {
	return {
		look,
		facts,
		/** The facts the look started in, taken when it showed. */
		shownWith: undefined as LookFacts | undefined,
		stopped: false,
		show() {
			this.shownWith = { ...facts };
			tell.shown();
		},
		end: (reason: LookEnd = 'refused') => tell.ended(reason),
		calls
	};
}

/**
 * Runs the step over `looks`, whose looks the test moves by hand. `trail` is what happened, in order: each look tried or stopped and
 * each report; `onReport` runs after the report was noted.
 */
async function runScripted(
	looks: readonly Look[],
	onReport: (report: LookReport, step: ReturnType<typeof runLooks>) => void = () => {},
	host = {} as HTMLElement
) {
	const tried: ReturnType<typeof scriptedLook>[] = [];
	const trail: (string | LookReport)[] = [];
	const start: LookStart = (_, look, facts, tell) => {
		trail.push(`try ${look.path}`);
		const calls: unknown[][] = [];
		const scripted = scriptedLook(look, facts, tell, calls);
		tried.push(scripted);
		return {
			carriesVoice: look.kind === 'video',
			stop: () => {
				scripted.stopped = true;
				trail.push(`stop ${look.path}`);
			},
			think: (working) => void calls.push(['think', working]),
			listen: (speaker) => void calls.push(['listen', speaker]),
			speak: (sentence) => void calls.push(['speak', sentence]),
			gesture: (name) => void calls.push(['gesture', name]),
			frame: (name) => void calls.push(['frame', name]),
			mute: (muted) => void calls.push(['mute', muted])
		};
	};
	const step = runLooks(start, host, looks, (report) => {
		trail.push(report);
		onReport(report, step);
	});
	const reportsBeforeReturn = trail.filter((entry) => typeof entry !== 'string').length;
	await Promise.resolve();
	return { step, tried, trail, reportsBeforeReturn };
}

type Run = Awaited<ReturnType<typeof runScripted>>;

/** Gives the step a new order and lets it take effect. */
async function order(run: Run, looks: readonly Look[]): Promise<void> {
	run.step.order(looks);
	await Promise.resolve();
}

/** The last try of `look`. */
const tryOf = (run: Run, look: Look) => run.tried.filter((tried) => tried.look === look).at(-1)!;

const shown = (look: Look): LookReport => ({ state: 'shown', look, carriesVoice: look.kind === 'video' });
const ended = (look: Look, reason: LookEnd = 'refused', wasShown = false): LookReport => ({ state: 'ended', look, reason, wasShown });
const none: LookReport = { state: 'none' };

const speaker = {} as Element;
const sentence = { mood: 'happy' } as const;

/** Every verb of the handle that reaches a look, one call each. */
function callEveryVerb(step: ReturnType<typeof runLooks>): void {
	step.think(true);
	step.listen(speaker);
	step.speak(sentence);
	step.gesture(figureGesture.wave);
	step.frame(figureFraming.face);
	step.mute(true);
}

describe('the step over an app looks', () => {
	it.each<[string, readonly Look[], (run: Run) => void, readonly (string | LookReport)[]]>([
		['one look that shows reports shown, naming the app object', [first], (run) => tryOf(run, first).show(), ['try /first.vrm', shown(first)]],
		['a look that ends before it showed, alone in the list, reports ended then none', [first], (run) => tryOf(run, first).end('unloaded'), ['try /first.vrm', ended(first, 'unloaded'), none]],
		[
			'a look that ends after it showed reports shown, ended and none',
			[first],
			(run) => {
				tryOf(run, first).show();
				tryOf(run, first).end('lost');
			},
			['try /first.vrm', shown(first), ended(first, 'lost', true), none]
		],
		[
			'two looks are tried in the list order, the second only once the first ended, and the first not again',
			[first, second],
			(run) => {
				tryOf(run, first).end('slow');
				tryOf(run, second).show();
				tryOf(run, second).end('unsupported');
			},
			['try /first.vrm', ended(first, 'slow'), 'try /second.vrm', shown(second), ended(second, 'unsupported', true), none]
		],
		['an empty list reports none alone', [], () => {}, [none]],
		[
			'a figure behind a video stands in while the video loads, and the video replaces it',
			[video, first],
			(run) => {
				tryOf(run, first).show();
				tryOf(run, video).show();
			},
			['try /video', 'try /first.vrm', shown(first), 'stop /first.vrm', shown(video)]
		],
		['a video that draws first stops the stand-in', [video, first], (run) => tryOf(run, video).show(), ['try /video', 'try /first.vrm', shown(video), 'stop /first.vrm']],
		[
			'a video that ends first leaves the stand-in to go on',
			[video, first],
			(run) => {
				tryOf(run, video).end('closed');
				tryOf(run, first).show();
			},
			['try /video', 'try /first.vrm', ended(video, 'closed'), shown(first)]
		],
		[
			'a stand-in that ends first leaves the video to go on',
			[video, first],
			(run) => {
				tryOf(run, first).end('lost');
				tryOf(run, video).show();
			},
			['try /video', 'try /first.vrm', ended(first, 'lost'), shown(video)]
		],
		[
			'a video and its stand-in that both end report none after the second',
			[video, first],
			(run) => {
				tryOf(run, first).end('lost');
				tryOf(run, video).end('closed');
			},
			['try /video', 'try /first.vrm', ended(first, 'lost'), ended(video, 'closed'), none]
		],
		[
			'videos are tried one at a time beside the stand-in',
			[video, otherVideo, first],
			(run) => {
				tryOf(run, first).show();
				tryOf(run, video).end('closed');
				tryOf(run, otherVideo).show();
			},
			['try /video', 'try /first.vrm', shown(first), ended(video, 'closed'), 'try /other-video', 'stop /first.vrm', shown(otherVideo)]
		],
		['no video is tried behind a figure that has not ended', [first, video], (run) => tryOf(run, first).show(), ['try /first.vrm', shown(first)]],
		['a video with no figure behind it is tried alone', [video], (run) => tryOf(run, video).end('closed'), ['try /video', ended(video, 'closed'), none]],
		['a look that tells nothing changes nothing for the one that stands in', [video, first], (run) => tryOf(run, first).show(), ['try /video', 'try /first.vrm', shown(first)]],
		[
			'the same object twice in the list is one look',
			[video, video, first],
			(run) => tryOf(run, video).end('closed'),
			['try /video', 'try /first.vrm', ended(video, 'closed')]
		]
	])('%s, and reports nothing before show returned', async (_, looks, move, expected) => {
		const run = await runScripted(looks);
		move(run);

		expect(run.trail).toEqual(expected);
		const named = run.trail.flatMap((entry) => (typeof entry === 'object' && 'look' in entry ? [entry.look] : []));
		expect(named.every((look) => looks.includes(look))).toBe(true);
		expect(run.reportsBeforeReturn).toBe(0);
	});

	const equalToFirst = lookAt(first.path);
	it.each<[string, (run: Run) => Promise<void> | void, readonly (string | LookReport)[]]>([
		[
			'a video ordered ahead of the shown figure is tried beside it and replaces it at its first picture',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
			},
			['try /video', 'stop /first.vrm', shown(video)]
		],
		[
			'a look ahead that ends before it draws leaves the shown one untouched',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).end('closed');
			},
			['try /video', ended(video, 'closed')]
		],
		[
			'two looks ahead are tried one after the other while the shown one stays',
			async (run) => {
				await order(run, [video, otherVideo, first]);
				tryOf(run, video).end('closed');
			},
			['try /video', ended(video, 'closed'), 'try /other-video']
		],
		['the same order again, a new array of the same objects, does nothing', (run) => order(run, [first]), []],
		[
			'an equal new object in place of the shown look is tried beside it and replaces it',
			async (run) => {
				await order(run, [equalToFirst]);
				tryOf(run, equalToFirst).show();
			},
			['try /first.vrm', 'stop /first.vrm', shown(equalToFirst)]
		],
		[
			'of two orders in one task only the last is followed',
			async (run) => {
				run.step.order([video, first]);
				await order(run, [otherVideo, first]);
			},
			['try /other-video']
		],
		[
			'a second order with another look ahead stops the try without a report',
			async (run) => {
				await order(run, [video, first]);
				await order(run, [otherVideo, first]);
			},
			['try /video', 'stop /video', 'try /other-video']
		],
		[
			'a second order that keeps the look being tried due lets its try go on',
			async (run) => {
				await order(run, [video, first]);
				await order(run, [video, second, first]);
			},
			['try /video']
		],
		[
			'an order that puts the shown look first again stops the try, and a later order tries that look again',
			async (run) => {
				await order(run, [video, first]);
				await order(run, [first, video]);
				await order(run, [video, first]);
			},
			['try /video', 'stop /video', 'try /video']
		],
		[
			'a shown video stays until the figure ordered ahead of it has drawn',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
				await order(run, [first, video]);
				tryOf(run, first).show();
			},
			['try /video', 'stop /first.vrm', shown(video), 'try /first.vrm', 'stop /video', shown(first)]
		],
		[
			'a shown video left out of the order stays until the figure has drawn',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
				await order(run, [first]);
				tryOf(run, first).show();
			},
			['try /video', 'stop /first.vrm', shown(video), 'try /first.vrm', 'stop /video', shown(first)]
		],
		[
			'a shown look left out of the order is taken out once every look of the order ended',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
				await order(run, [first]);
				tryOf(run, first).end('lost');
			},
			['try /video', 'stop /first.vrm', shown(video), 'try /first.vrm', ended(first, 'lost'), 'stop /video', none]
		],
		[
			'a shown look the order still names stays when the looks ahead of it end',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
				await order(run, [first, video]);
				tryOf(run, first).end('lost');
			},
			['try /video', 'stop /first.vrm', shown(video), 'try /first.vrm', ended(first, 'lost')]
		],
		[
			'an empty order takes the shown look out, and a second one tells nothing',
			async (run) => {
				await order(run, []);
				await order(run, []);
			},
			['stop /first.vrm', none]
		],
		[
			'an empty order stops the look being tried and takes the shown one out',
			async (run) => {
				await order(run, [video, first]);
				await order(run, []);
			},
			['try /video', 'stop /video', 'stop /first.vrm', none]
		],
		[
			'an ended look listed again is skipped, and a new object for it is tried',
			async (run) => {
				tryOf(run, first).end('lost');
				await order(run, [first]);
				await order(run, [equalToFirst]);
			},
			[ended(first, 'lost', true), none, 'try /first.vrm']
		],
		[
			'the shown look that ends while a better one loads is reported as shown, and the better one follows',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, first).end('lost');
				tryOf(run, video).show();
			},
			['try /video', ended(first, 'lost', true), shown(video)]
		],
		[
			'a replaced figure is tried afresh and shown when the video over it ends',
			async (run) => {
				await order(run, [video, first]);
				tryOf(run, video).show();
				tryOf(run, video).end('closed');
				tryOf(run, first).show();
			},
			['try /video', 'stop /first.vrm', shown(video), ended(video, 'closed', true), 'try /first.vrm', shown(first)]
		]
	])('%s', async (_, move, expected) => {
		const run = await runScripted([first]);
		tryOf(run, first).show();
		const before = run.trail.length;
		await move(run);

		expect(run.trail.slice(before)).toEqual(expected);
	});

	it('names the object the app passed, not an equal one', async () => {
		const run = await runScripted([first]);
		tryOf(run, first).show();
		await order(run, [equalToFirst]);
		tryOf(run, equalToFirst).show();

		const report = run.trail.at(-1) as Extract<LookReport, { state: 'shown' }>;
		expect(report.look).toBe(equalToFirst);
	});

	it.each<[string, (run: Run, looks: Look[]) => Promise<void> | void]>([
		['show', () => {}],
		['order', (run, looks) => order(run, looks)]
	])('takes a list as %s was given it, so a later change to the app array changes nothing', async (_, give) => {
		const looks = [first, second];
		const run = await runScripted(looks);
		const given = give(run, looks);
		looks.length = 0;
		await given;
		tryOf(run, first).end();

		expect(run.trail.at(-1)).toBe('try /second.vrm');
	});

	it('takes the list of show and the order given in the same task as one order', async () => {
		const trail: string[] = [];
		const step = runLooks(
			(_, look) => {
				trail.push(look.path);
				return silentAttempt();
			},
			{} as HTMLElement,
			[first],
			() => {}
		);
		step.order([video, first]);
		await Promise.resolve();

		expect(trail).toEqual(['/video', '/first.vrm']);
	});

	it('keeps the try of a figure that is still loading when a video is ordered ahead of it', async () => {
		const run = await runScripted([first]);
		await order(run, [video, first]);
		tryOf(run, first).show();

		expect(run.trail).toEqual(['try /first.vrm', 'try /video', shown(first)]);
	});

	it('reports nothing for a step disposed right after show, and tries nothing for an order given before a dispose', async () => {
		const reports: LookReport[] = [];
		const fail: LookStart = () => {
			throw new Error('no look is tried');
		};
		const step = runLooks(fail, {} as HTMLElement, [first], (report) => void reports.push(report));
		step.order([video, first]);
		step.dispose();
		step.order([video]);
		const emptyStep = runLooks(fail, {} as HTMLElement, [], (report) => void reports.push(report));
		emptyStep.dispose();
		await Promise.resolve();

		expect(reports).toEqual([]);
	});

	it('gives the look that shows the last think, listen, speak, frame and mute, and drops a gesture given before', async () => {
		const run = await runScripted([first]);
		run.step.think(true);
		run.step.listen(null);
		run.step.speak({});
		run.step.frame(figureFraming.face);
		callEveryVerb(run.step);
		tryOf(run, first).show();

		expect(tryOf(run, first).shownWith).toEqual({ thinking: true, speaker, sentence, framing: figureFraming.face, muted: true });
		expect(tryOf(run, first).calls).toEqual([]);
	});

	it('hands each verb to the shown look as it was called, and mute as a yes or no', async () => {
		const run = await runScripted([first]);
		tryOf(run, first).show();
		callEveryVerb(run.step);
		run.step.think(1 as unknown as boolean);
		run.step.mute('yes' as unknown as boolean);

		expect(tryOf(run, first).calls).toEqual([
			['think', true],
			['listen', speaker],
			['speak', sentence],
			['gesture', figureGesture.wave],
			['frame', figureFraming.face],
			['mute', true],
			['think', 1],
			['mute', false]
		]);
		expect(tryOf(run, first).facts.thinking).toBe(false);
		expect(tryOf(run, first).facts.muted).toBe(false);
	});

	it('drops a frame value that is no framing and keeps the framing it has', async () => {
		const run = await runScripted([first]);
		run.step.frame(figureFraming.upperBody);
		run.step.frame('constructor' as FigureFraming);
		tryOf(run, first).show();
		run.step.frame('sideways' as FigureFraming);

		expect(tryOf(run, first).shownWith?.framing).toBe(figureFraming.upperBody);
		expect(tryOf(run, first).facts.framing).toBe(figureFraming.upperBody);
		expect(tryOf(run, first).calls).toEqual([]);
	});

	it('keeps every state a shown video was given for the figure that follows it, and a muted video hands mute on to the next', async () => {
		const run = await runScripted([video]);
		tryOf(run, video).show();
		callEveryVerb(run.step);
		await order(run, [otherVideo]);
		tryOf(run, otherVideo).show();
		await order(run, [first]);
		tryOf(run, first).show();

		const facts = { thinking: true, speaker, sentence, framing: figureFraming.face, muted: true };
		expect(tryOf(run, otherVideo).shownWith).toEqual(facts);
		expect(tryOf(run, first).shownWith).toEqual(facts);
		expect(tryOf(run, first).calls).toEqual([]);
	});

	it('rests after none with the facts said before and after it, and a new order starts again', async () => {
		const run = await runScripted([first]);
		tryOf(run, first).show();
		run.step.think(true);
		run.step.speak(sentence);
		tryOf(run, first).end();
		run.step.listen(speaker);
		run.step.gesture(figureGesture.wave);
		run.step.frame(figureFraming.face);
		run.step.mute(true);
		await order(run, [second]);
		tryOf(run, second).show();
		tryOf(run, second).end();

		expect(tryOf(run, second).shownWith).toEqual({ thinking: true, speaker, sentence, framing: figureFraming.face, muted: true });
		expect(tryOf(run, second).calls).toEqual([]);
		expect(tryOf(run, first).calls).toEqual([
			['think', true],
			['speak', sentence]
		]);
		expect(run.trail.slice(-5)).toEqual([none, 'try /second.vrm', shown(second), ended(second, 'refused', true), none]);
	});

	it.each<[string, (run: Run) => void]>([
		['disposed while a look is tried', (run) => run.step.dispose()],
		[
			'disposed while a look is shown, twice',
			(run) => {
				tryOf(run, first).show();
				run.step.dispose();
				run.step.dispose();
			}
		]
	])('%s: stops the look, reports nothing more and ignores the verbs', async (_, dispose) => {
		const run = await runScripted([first, second]);
		callEveryVerb(run.step);
		dispose(run);
		const trailAtDispose = [...run.trail];
		const callsAtDispose = [...tryOf(run, first).calls];
		callEveryVerb(run.step);
		await order(run, [video]);

		expect(tryOf(run, first).stopped).toBe(true);
		expect(run.trail).toEqual(trailAtDispose);
		expect(tryOf(run, first).calls).toEqual(callsAtDispose);
		expect(run.tried).toHaveLength(1);
	});

	it('stops the shown look and every look being tried at dispose', async () => {
		const run = await runScripted([first]);
		tryOf(run, first).show();
		await order(run, [video, first]);
		run.step.dispose();

		expect(run.tried.map((tried) => tried.stopped)).toEqual([true, true]);
	});

	it('lets go of the speaker element, the sentence and the looks at dispose', async () => {
		setFlagsFromString('--expose_gc');
		const collect = runInNewContext('gc') as () => void;
		const disposedRun = async () => {
			// The scripted looks and the trail hold the looks of their own, so this step is tried by a start that keeps none.
			const looks = [videoAt('/held-video'), lookAt('/held.vrm')];
			const element = {} as Element;
			const spoken = { mood: 'happy' } as const;
			const step = runLooks(
				silentAttempt,
				{} as HTMLElement,
				looks,
				() => {}
			);
			step.listen(element);
			step.speak({ ...spoken });
			await Promise.resolve();
			step.dispose();
			return { step, held: [...looks, element].map((value) => new WeakRef<object>(value)) };
		};
		const { step, held } = await disposedRun();
		await new Promise((resolve) => setTimeout(resolve));
		collect();

		expect(held.map((reference) => reference.deref())).toEqual([undefined, undefined, undefined]);
		step.dispose();
	});

	it.each<[string, LookReport['state']]>([
		['shown', 'shown'],
		['ended', 'ended']
	])('a dispose inside onReport of %s ends the step: the next look is not tried', async (_, state) => {
		const run = await runScripted([first, second], (report, step) => {
			if (report.state === state) step.dispose();
		});
		if (state === 'shown') tryOf(run, first).show();
		else tryOf(run, first).end();

		expect(run.tried).toHaveLength(1);
		expect(run.trail.filter((entry) => typeof entry !== 'string').map((report) => report.state)).toEqual([state]);
	});

	it.each<[string, (report: LookReport, step: ReturnType<typeof runLooks>) => void, readonly (string | LookReport)[]]>([
		[
			'an order inside shown is followed once',
			(report, step) => {
				if (report.state === 'shown' && report.look === first) step.order([video, first]);
			},
			['try /first.vrm', shown(first), 'try /video', ended(video, 'closed')]
		],
		[
			'an order inside ended is followed once',
			(report, step) => {
				if (report.state === 'ended') step.order([otherVideo, first]);
				if (report.state === 'shown') step.order([video, first]);
			},
			['try /first.vrm', shown(first), 'try /video', ended(video, 'closed'), 'try /other-video']
		],
		[
			'mute and a verb inside shown and ended change no report',
			(report, step) => {
				if (report.state === 'shown') step.order([video, first]);
				callEveryVerb(step);
			},
			['try /first.vrm', shown(first), 'try /video', ended(video, 'closed')]
		],
		[
			'a dispose inside ended while another look is shown stops that one',
			(report, step) => {
				if (report.state === 'shown') step.order([video, otherVideo, first]);
				if (report.state === 'ended') step.dispose();
			},
			['try /first.vrm', shown(first), 'try /video', ended(video, 'closed'), 'stop /first.vrm']
		]
	])('%s', async (_, onReport, expected) => {
		const run = await runScripted([first], onReport);
		tryOf(run, first).show();
		await Promise.resolve();
		tryOf(run, video).end('closed');
		await Promise.resolve();

		expect(run.trail).toEqual(expected);
	});

	it('a dispose inside shown of the look that replaced another stops it, and nothing follows', async () => {
		const run = await runScripted([first], (report, step) => {
			if (report.state === 'shown' && report.look === video) step.dispose();
		});
		tryOf(run, first).show();
		await order(run, [video, first]);
		tryOf(run, video).show();
		await Promise.resolve();

		expect(run.trail).toEqual(['try /first.vrm', shown(first), 'try /video', 'stop /first.vrm', shown(video), 'stop /video']);
	});

	it('an order or mute inside none starts the step again in the kept facts', async () => {
		const run = await runScripted([first], (report, step) => {
			if (report.state !== 'none') return;
			step.mute(true);
			step.order([second]);
		});
		tryOf(run, first).end();
		await Promise.resolve();
		tryOf(run, second).show();

		expect(tryOf(run, second).shownWith?.muted).toBe(true);
		expect(run.trail).toEqual(['try /first.vrm', ended(first), none, 'try /second.vrm', shown(second)]);
	});

	it.each<[string, LookReport['state']]>([
		['ended, after a dispose', 'ended'],
		['none', 'none']
	])('a new step on the host inside onReport of %s runs, and nothing follows from the old one', async (_, state) => {
		const later: Run[] = [];
		let started: Promise<void> | undefined;
		const host = {} as HTMLElement;
		const run = await runScripted(
			[first],
			(report, step) => {
				if (report.state !== state) return;
				step.dispose();
				started = runScripted([second], undefined, host).then((next) => void later.push(next));
			},
			host
		);
		tryOf(run, first).end();
		await started;
		tryOf(later[0]!, second).show();

		expect(run.trail.at(-1)).toHaveProperty('state', state);
		expect(later[0]!.trail).toEqual(['try /second.vrm', shown(second)]);
		expect(run.tried).toHaveLength(1);
	});
});
