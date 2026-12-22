import { describe, expect, it } from 'vitest';
import { figureFraming, type FigureFraming } from './framings.js';
import { figureGesture } from './gestures.js';
import type { Look, LookEnd, LookReport } from './lookOptions.js';
import { runLooks, type LookFacts, type LookStart } from './lookStep.js';

const lookAt = (path: string): Look => ({ kind: 'figure', path });
const first = lookAt('/first.vrm');
const second = lookAt('/second.vrm');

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
 * Runs the step over `looks`, whose looks the test moves by hand. `trail` is what happened, in order: the look tried and each report;
 * `onReport` runs after the report was noted.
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
			stop: () => void (scripted.stopped = true),
			think: (working) => void calls.push(['think', working]),
			listen: (speaker) => void calls.push(['listen', speaker]),
			speak: (sentence) => void calls.push(['speak', sentence]),
			gesture: (name) => void calls.push(['gesture', name]),
			frame: (name) => void calls.push(['frame', name])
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

const shown = (look: Look): LookReport => ({ state: 'shown', look });
const ended = (look: Look, reason: LookEnd = 'refused'): LookReport => ({ state: 'ended', look, reason });
const none: LookReport = { state: 'none' };

const speaker = {} as Element;
const sentence = { mood: 'happy' } as const;

/** Every verb of the handle, one call each. */
function callEveryVerb(step: ReturnType<typeof runLooks>): void {
	step.think(true);
	step.listen(speaker);
	step.speak(sentence);
	step.gesture(figureGesture.wave);
	step.frame(figureFraming.face);
}

describe('the step over an app looks', () => {
	it.each<[string, readonly Look[], (tried: Awaited<ReturnType<typeof runScripted>>['tried']) => void, readonly (string | LookReport)[]]>([
		['one look that shows reports shown, naming the app object', [first], (tried) => tried[0]!.show(), ['try /first.vrm', shown(first)]],
		['a look that ends before it showed, alone in the list, reports ended then none', [first], (tried) => tried[0]!.end('unloaded'), ['try /first.vrm', ended(first, 'unloaded'), none]],
		[
			'a look that ends after it showed reports shown, ended and none',
			[first],
			(tried) => {
				tried[0]!.show();
				tried[0]!.end('lost');
			},
			['try /first.vrm', shown(first), ended(first, 'lost'), none]
		],
		[
			'two looks are tried in the list order, the second only once the first ended, and the first not again',
			[first, second],
			(tried) => {
				tried[0]!.end('slow');
				tried[1]!.show();
				tried[1]!.end('unsupported');
			},
			['try /first.vrm', ended(first, 'slow'), 'try /second.vrm', shown(second), ended(second, 'unsupported'), none]
		],
		['an empty list reports none alone', [], () => {}, [none]]
	])('%s, and reports nothing before show returned', async (_, looks, move, expected) => {
		const run = await runScripted(looks);
		move(run.tried);

		expect(run.trail).toEqual(expected);
		const named = run.trail.flatMap((entry) => (typeof entry === 'object' && 'look' in entry ? [entry.look] : []));
		expect(named.every((look) => looks.includes(look))).toBe(true);
		expect(run.reportsBeforeReturn).toBe(0);
	});

	it('takes the list as it was given, so a later change to the app list changes nothing', async () => {
		const looks = [first, second];
		const run = await runScripted(looks);
		looks.length = 0;
		run.tried[0]!.end();

		expect(run.trail.at(-1)).toBe('try /second.vrm');
	});

	it('reports nothing for a step disposed right after show', async () => {
		const reports: LookReport[] = [];
		const step = runLooks(() => {
			throw new Error('no look is tried');
		}, {} as HTMLElement, [first], (report) => void reports.push(report));
		step.dispose();
		const emptyStep = runLooks(() => {
			throw new Error('no look is tried');
		}, {} as HTMLElement, [], (report) => void reports.push(report));
		emptyStep.dispose();
		await Promise.resolve();

		expect(reports).toEqual([]);
	});

	it('gives the look that shows the last think, listen, speak and frame, and drops a gesture given before', async () => {
		const run = await runScripted([first]);
		run.step.think(true);
		run.step.listen(null);
		run.step.speak({});
		run.step.frame(figureFraming.face);
		callEveryVerb(run.step);
		run.tried[0]!.show();

		expect(run.tried[0]!.shownWith).toEqual({ thinking: true, speaker, sentence, framing: figureFraming.face });
		expect(run.tried[0]!.calls).toEqual([]);
	});

	it('hands each verb to the shown look as it was called', async () => {
		const run = await runScripted([first]);
		run.tried[0]!.show();
		callEveryVerb(run.step);
		run.step.think(1 as unknown as boolean);

		expect(run.tried[0]!.calls).toEqual([
			['think', true],
			['listen', speaker],
			['speak', sentence],
			['gesture', figureGesture.wave],
			['frame', figureFraming.face],
			['think', 1]
		]);
		expect(run.tried[0]!.facts.thinking).toBe(false);
	});

	it('drops a frame value that is no framing and keeps the framing it has', async () => {
		const run = await runScripted([first]);
		run.step.frame(figureFraming.upperBody);
		run.step.frame('constructor' as FigureFraming);
		run.tried[0]!.show();
		run.step.frame('sideways' as FigureFraming);

		expect(run.tried[0]!.shownWith?.framing).toBe(figureFraming.upperBody);
		expect(run.tried[0]!.facts.framing).toBe(figureFraming.upperBody);
		expect(run.tried[0]!.calls).toEqual([]);
	});

	it('starts the second look in the facts given under the first', async () => {
		const run = await runScripted([first, second]);
		run.tried[0]!.show();
		callEveryVerb(run.step);
		run.tried[0]!.end('lost');
		run.tried[1]!.show();

		expect(run.tried[1]!.shownWith).toEqual({ thinking: true, speaker, sentence, framing: figureFraming.face });
		expect(run.tried[1]!.calls).toEqual([]);
	});

	it.each<[string, (run: Awaited<ReturnType<typeof runScripted>>) => void]>([
		['disposed while a look is tried', (run) => run.step.dispose()],
		[
			'disposed while a look is shown, twice',
			(run) => {
				run.tried[0]!.show();
				run.step.dispose();
				run.step.dispose();
			}
		]
	])('%s: stops the look, reports nothing more and ignores the verbs', async (_, dispose) => {
		const run = await runScripted([first, second]);
		callEveryVerb(run.step);
		dispose(run);
		const trailAtDispose = [...run.trail];
		const callsAtDispose = [...run.tried[0]!.calls];
		callEveryVerb(run.step);

		expect(run.tried[0]!.stopped).toBe(true);
		expect(run.trail).toEqual(trailAtDispose);
		expect(run.tried[0]!.calls).toEqual(callsAtDispose);
		expect(run.tried).toHaveLength(1);
	});

	it('ignores the verbs after none', async () => {
		const run = await runScripted([first]);
		run.tried[0]!.show();
		run.tried[0]!.end();
		callEveryVerb(run.step);
		run.step.dispose();

		expect(run.tried[0]!.calls).toEqual([]);
		expect(run.tried[0]!.facts).toEqual({ thinking: false, speaker: null, sentence: null, framing: undefined });
		expect(run.tried[0]!.stopped).toBe(false);
	});

	it.each<[string, (run: Awaited<ReturnType<typeof runScripted>>) => void]>([
		['dispose', (run) => run.step.dispose()],
		['none', (run) => run.tried[0]!.end()]
	])('lets go of the speaker element and the sentence on %s', async (_, finish) => {
		const run = await runScripted([first]);
		callEveryVerb(run.step);
		finish(run);

		expect(run.tried[0]!.facts.speaker).toBeNull();
		expect(run.tried[0]!.facts.sentence).toBeNull();
	});

	it.each<[string, LookReport['state'], (tried: Awaited<ReturnType<typeof runScripted>>['tried']) => void]>([
		['shown', 'shown', (tried) => tried[0]!.show()],
		['ended', 'ended', (tried) => tried[0]!.end()]
	])('a dispose inside onReport of %s ends the step: the next look is not tried', async (_, state, move) => {
		const run = await runScripted([first, second], (report, step) => {
			if (report.state === state) step.dispose();
		});
		move(run.tried);

		expect(run.tried).toHaveLength(1);
		expect(run.trail.at(-1)).toHaveProperty('state', state);
	});

	it.each<[string, LookReport['state']]>([
		['ended, after a dispose', 'ended'],
		['none', 'none']
	])('a new step on the host inside onReport of %s runs, and nothing follows from the old one', async (_, state) => {
		const later: Awaited<ReturnType<typeof runScripted>>[] = [];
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
		run.tried[0]!.end();
		await started;
		later[0]!.tried[0]!.show();

		expect(run.trail.at(-1)).toHaveProperty('state', state);
		expect(later[0]!.trail).toEqual(['try /second.vrm', shown(second)]);
		expect(run.tried).toHaveLength(1);
	});
});
