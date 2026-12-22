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

/** The step over `looks`: tries them one at a time in order with `start`, keeps the facts the app reported and tells `report` which look is shown. `report` does not throw. */
export function runLooks(start: LookStart, host: HTMLElement, looks: readonly Look[], report: (report: LookReport) => void): LookHandle {
	const waiting = [...looks];
	const facts: { -readonly [Fact in keyof LookFacts]: LookFacts[Fact] } = { thinking: false, speaker: null, sentence: null, framing: undefined };
	let tried: LookAttempt | undefined;
	let shown: LookAttempt | undefined;
	let over = false;

	/** Ends the step: the verbs are ignored from now on, and the app's element and sentence are let go. */
	const finish = () => {
		over = true;
		facts.speaker = null;
		facts.sentence = null;
	};
	const tryNext = () => {
		if (over) return;
		const look = waiting.shift();
		if (look === undefined) {
			finish();
			report({ state: 'none' });
			return;
		}
		tried = start(host, look, facts, {
			shown() {
				shown = tried;
				report({ state: 'shown', look });
			},
			ended(reason) {
				tried = undefined;
				shown = undefined;
				report({ state: 'ended', look, reason });
				tryNext();
			}
		});
	};
	// Deferred, so that nothing is reported before the app holds the handle.
	queueMicrotask(tryNext);

	return {
		think(working) {
			if (over) return;
			facts.thinking = working === true;
			shown?.think(working);
		},
		listen(speaker) {
			if (over) return;
			facts.speaker = speaker;
			shown?.listen(speaker);
		},
		speak(sentence) {
			if (over) return;
			facts.sentence = sentence;
			shown?.speak(sentence);
		},
		gesture(name) {
			if (!over) shown?.gesture(name);
		},
		frame(name) {
			if (over || !isFigureFraming(name)) return;
			facts.framing = name;
			shown?.frame(name);
		},
		dispose() {
			if (over) return;
			finish();
			tried?.stop();
		}
	};
}
