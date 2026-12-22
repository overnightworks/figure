import { isFigureFraming, type FigureFraming } from './framings.js';
import type { Look, LookEnd, LookHandle, LookReport } from './lookOptions.js';

/** The step's live record of the facts the app reported last; a look reads it when it shows. */
export interface LookFacts {
	readonly thinking: boolean;
	readonly speaker: Element | null;
	readonly sentence: Parameters<LookHandle['speak']>[0];
	readonly framing: FigureFraming | undefined;
}

/** A look being tried or shown: its verbs are called only once it told `shown`. */
export interface LookAttempt extends Pick<LookHandle, 'think' | 'listen' | 'speak' | 'gesture' | 'frame'> {
	stop(): void;
}

/**
 * Tries one look in `host`. `shown` and `ended` are each told at most once, after the function returned. `ended` is told with the look's
 * element gone, and a look that ends releases what `stop` releases: its pending fetches and timer stop, and its figure is disposed, or
 * as soon as `mount` resolves. After `stop` a look tells nothing.
 */
export type LookStart = (host: HTMLElement, look: Look, facts: LookFacts, tell: { shown(): void; ended(reason: LookEnd): void }) => LookAttempt;

/** What the step holds while it runs: the kept facts, the look that is shown, and whether it is over. */
interface StepState {
	readonly facts: { -readonly [Fact in keyof LookFacts]: LookFacts[Fact] };
	shown: LookAttempt | undefined;
	over: boolean;
}

/** The handle's verbs: each keeps its fact and hands the call to the shown look, and all are ignored once the step is over. */
function verbsOf(step: StepState): Omit<LookHandle, 'dispose'> {
	return {
		think(working) {
			if (step.over) return;
			step.facts.thinking = working === true;
			step.shown?.think(working);
		},
		listen(speaker) {
			if (step.over) return;
			step.facts.speaker = speaker;
			step.shown?.listen(speaker);
		},
		speak(sentence) {
			if (step.over) return;
			step.facts.sentence = sentence;
			step.shown?.speak(sentence);
		},
		gesture(name) {
			if (!step.over) step.shown?.gesture(name);
		},
		frame(name) {
			if (step.over || !isFigureFraming(name)) return;
			step.facts.framing = name;
			step.shown?.frame(name);
		}
	};
}

/** The step over `looks`: tries them one at a time in order with `start`, keeps the facts the app reported and tells `report` which look is shown. `report` does not throw. */
export function runLooks(start: LookStart, host: HTMLElement, looks: readonly Look[], report: (report: LookReport) => void): LookHandle {
	const waiting = [...looks];
	const step: StepState = { facts: { thinking: false, speaker: null, sentence: null, framing: undefined }, shown: undefined, over: false };
	let tried: LookAttempt | undefined;

	/** Ends the step: the verbs are ignored from now on, and the app's element and sentence are let go. */
	const finish = () => {
		step.over = true;
		step.facts.speaker = null;
		step.facts.sentence = null;
	};
	const tryNext = () => {
		if (step.over) return;
		const look = waiting.shift();
		if (look === undefined) {
			finish();
			report({ state: 'none' });
			return;
		}
		tried = start(host, look, step.facts, {
			shown() {
				step.shown = tried;
				report({ state: 'shown', look });
			},
			ended(reason) {
				tried = undefined;
				step.shown = undefined;
				report({ state: 'ended', look, reason });
				tryNext();
			}
		});
	};
	// Deferred, so that nothing is reported before the app holds the handle.
	queueMicrotask(tryNext);

	return {
		...verbsOf(step),
		dispose() {
			if (step.over) return;
			finish();
			tried?.stop();
		}
	};
}
