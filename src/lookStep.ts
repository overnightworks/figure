import { isFigureFraming, type FigureFraming } from './framings.js';
import type { Look, LookEnd, LookHandle, LookReport } from './lookOptions.js';

/** The step's live record of the facts the app reported last; a look reads it when it shows. */
export interface LookFacts {
	readonly thinking: boolean;
	readonly speaker: Element | null;
	readonly sentence: Parameters<LookHandle['speak']>[0];
	readonly framing: FigureFraming | undefined;
	readonly muted: boolean;
}

/** A look being tried or shown: its verbs are called only once it told `shown`. */
export interface LookAttempt extends Omit<LookHandle, 'order' | 'dispose'> {
	/** Whether the agent's voice comes from this look. */
	readonly carriesVoice: boolean;
	stop(): void;
}

/**
 * Tries one look in `host`, out of sight and silent until it tells `shown`. `shown` and `ended` are each told at most once, after the
 * function returned and never inside a verb. `ended` is told with the look's element gone, and a look that ends releases what `stop`
 * releases. After `stop` a look tells nothing. A `returning` look is a figure that ended with `slow` before: it tells `shown` only once its
 * figure is proven.
 */
export type LookStart<Kind extends Look = Look> = (
	host: HTMLElement,
	look: Kind,
	facts: LookFacts,
	tell: { shown(): void; ended(reason: LookEnd): void },
	returning: boolean
) => LookAttempt;

/** A look with its try. */
interface Tried {
	readonly look: Look;
	readonly attempt: LookAttempt;
}

/** The waits before the returns of a look that was too slow, of which the last repeats. */
const returnWaitMilliseconds = [60_000, 120_000, 240_000, 300_000] as const;

/** A look that ended with `slow` and has not been shown since. */
interface Comeback {
	/** How many returns it has been made to wait for. */
	readonly returns: number;
	/** The running wait; once it is over there is none, and a return of the look may run. */
	readonly wait: ReturnType<typeof setTimeout> | undefined;
}

/** What the step holds while it runs. */
interface StepState {
	readonly start: LookStart;
	readonly host: HTMLElement;
	readonly report: (report: LookReport) => void;
	readonly facts: { -readonly [Fact in keyof LookFacts]: LookFacts[Fact] };
	/** The app's last order. */
	order: readonly Look[];
	/** The looks that ended for good, which are not tried again. */
	readonly ended: WeakSet<Look>;
	/** The looks that wait for a return or run one. Until it is shown the step goes on as if the order did not name such a look. */
	readonly comebacks: Map<Look, Comeback>;
	/** Numbers from 0 up to 1 that spread the waits, so that figures that ended together do not return together. */
	readonly random: () => number;
	tries: readonly Tried[];
	shown: Tried | undefined;
	/** Whether `none` is the last thing told. */
	resting: boolean;
	over: boolean;
}

/** The handle's verbs: each keeps its fact and hands the call to the shown look, and all are ignored once the step is over. */
function verbsOf(step: StepState): Omit<LookHandle, 'order' | 'dispose'> {
	return {
		think(working) {
			if (step.over) return;
			step.facts.thinking = working === true;
			step.shown?.attempt.think(working);
		},
		listen(speaker) {
			if (step.over) return;
			step.facts.speaker = speaker;
			step.shown?.attempt.listen(speaker);
		},
		speak(sentence) {
			if (step.over) return;
			step.facts.sentence = sentence;
			step.shown?.attempt.speak(sentence);
		},
		gesture(name) {
			if (!step.over) step.shown?.attempt.gesture(name);
		},
		frame(name) {
			if (step.over || !isFigureFraming(name)) return;
			step.facts.framing = name;
			step.shown?.attempt.frame(name);
		},
		mute(muted) {
			if (step.over) return;
			step.facts.muted = muted === true;
			step.shown?.attempt.mute(step.facts.muted);
		}
	};
}

/**
 * The looks to be tried now: the first that is left of the order, unless it is the shown one. While nothing is shown and that look is a
 * video, whose start takes seconds, the first figure behind it is tried as well and stands in.
 */
function dueLooks({ order, ended, comebacks, shown }: StepState): readonly Look[] {
	const left = order.filter((look) => !ended.has(look) && !comebacks.has(look));
	const [first] = left;
	if (first === undefined || first === shown?.look) return [];
	const standIn = shown === undefined && first.kind === 'video' ? left.find((look) => look.kind === 'figure') : undefined;
	return standIn === undefined ? [first] : [first, standIn];
}

/** The look whose return may run: the first of the order whose wait is over, unless the shown look stands ahead of it. */
function returningLook({ order, comebacks, shown }: StepState): Look | undefined {
	for (const look of order) {
		if (look === shown?.look) return undefined;
		const comeback = comebacks.get(look);
		if (comeback !== undefined && comeback.wait === undefined) return look;
	}
	return undefined;
}

/** Has `look` wait for its next return: its wait times 0.75 to 1.25. */
function awaitReturn(step: StepState, look: Look): void {
	const returns = step.comebacks.get(look)?.returns ?? 0;
	const milliseconds = returnWaitMilliseconds[Math.min(returns, returnWaitMilliseconds.length - 1)]! * (0.75 + step.random() / 2);
	const wait = setTimeout(() => {
		step.comebacks.set(look, { returns: returns + 1, wait: undefined });
		followOrder(step);
	}, milliseconds);
	step.comebacks.set(look, { returns: returns + 1, wait });
}

/** Starts the try of `look`, whose two ends move the step on. */
function tryLook(step: StepState, look: Look): Tried {
	const leaveTries = () => {
		step.tries = step.tries.filter((other) => other !== tried);
	};
	const returning = step.comebacks.has(look);
	const tell: Parameters<LookStart>[3] = {
		shown() {
			leaveTries();
			step.comebacks.delete(look);
			// A return is not due, so only this ends the rest it may be shown in.
			step.resting = false;
			step.shown?.attempt.stop();
			step.shown = tried;
			step.report({ state: 'shown', look, carriesVoice: tried.attempt.carriesVoice });
			followOrder(step);
		},
		ended(reason) {
			leaveTries();
			const wasShown = step.shown === tried;
			if (wasShown) step.shown = undefined;
			const unshownReturn = returning && !wasShown;
			if (reason === 'slow' || unshownReturn) awaitReturn(step, look);
			else step.ended.add(look);
			if (!unshownReturn) step.report({ state: 'ended', look, reason, wasShown });
			followOrder(step);
		}
	};
	const tried: Tried = { look, attempt: step.start(step.host, look, step.facts, tell, returning) };
	return tried;
}

/** Brings the tries and the shown look to the order: it changes nothing where they already follow it, so any report may call for a new order. */
function followOrder(step: StepState): void {
	if (step.over) return;
	const due = dueLooks(step);
	const returning = returningLook(step);
	// A return runs beside the due looks and holds none of them back.
	const trying = returning === undefined ? due : [...due, returning];
	for (const { look, attempt } of step.tries) if (!trying.includes(look)) attempt.stop();
	step.tries = trying.map((look) => step.tries.find((tried) => tried.look === look) ?? tryLook(step, look));
	if (due.length > 0) step.resting = false;
	else if (step.shown === undefined || !step.order.includes(step.shown.look)) {
		step.shown?.attempt.stop();
		step.shown = undefined;
		if (step.resting) return;
		step.resting = true;
		step.report({ state: 'none' });
	}
}

/**
 * The step over `looks`: tries with `start` the looks its order makes due, gives a figure that was too slow its returns after waits that
 * `random` spreads, keeps the facts the app reported and tells `report` which look is shown. `report` does not throw.
 */
export function runLooks(start: LookStart, host: HTMLElement, looks: readonly Look[], report: (report: LookReport) => void, random: () => number): LookHandle {
	const step: StepState = {
		start,
		host,
		report,
		facts: { thinking: false, speaker: null, sentence: null, framing: undefined, muted: false },
		order: [],
		ended: new WeakSet(),
		comebacks: new Map(),
		random,
		tries: [],
		shown: undefined,
		resting: false,
		over: false
	};
	const order = (next: readonly Look[]) => {
		if (step.over) return;
		step.order = [...next];
		// Deferred, so that nothing is reported inside the app's call and only the last order of a task is followed.
		queueMicrotask(() => followOrder(step));
	};
	order(looks);

	return {
		...verbsOf(step),
		order,
		dispose() {
			if (step.over) return;
			step.over = true;
			for (const { attempt } of step.tries) attempt.stop();
			step.shown?.attempt.stop();
			// A disposed handle holds nothing of the app's: not its element and sentence, and not its looks, which may name a relay's credential.
			step.facts.speaker = null;
			step.facts.sentence = null;
			for (const { wait } of step.comebacks.values()) clearTimeout(wait);
			step.comebacks.clear();
			step.order = [];
			step.tries = [];
			step.shown = undefined;
		}
	};
}
