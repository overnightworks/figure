import { hideUntilShown } from './hideUntilShown.js';
import type { FigureLook, LookEnd } from './lookOptions.js';
import type { LookAttempt, LookFacts, LookStart } from './lookStep.js';
import type { FigureHandle } from './mountOptions.js';
import { figureSignal } from './signals.js';

/** How long after a look was tried a persona's clip is waited for: `mount` reads the clips once, and a path that never answers must not hold the figure. */
const clipWaitMilliseconds = 10_000;

/** The load of the code that draws a figure. */
export type DrawingLoad = () => Promise<Pick<typeof import('./draw.js'), 'mount'>>;

/** Loads the code that draws a figure; asking again gets the load the browser already holds. */
export const loadDrawing: DrawingLoad = () => import('./draw.js');

async function fetchBytes(path: string, signal: AbortSignal): Promise<Uint8Array> {
	const response = await fetch(path, { signal });
	if (!response.ok) throw new Error(`${path} answered ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}

/** The bytes of the clips that come before `waiting` aborts, which it does here at the end of the wait; a clip that does not come is left out. */
async function fetchClips(paths: FigureLook['gestures'], waiting: AbortController) {
	const timer = setTimeout(() => waiting.abort(), clipWaitMilliseconds);
	// An entry may hold `undefined`, which `fetch` would request as the relative URL of that name.
	const named = Object.entries(paths ?? {}).filter(([, path]) => path !== undefined);
	const clips = await Promise.all(
		named.map(([name, path]) =>
			fetchBytes(path, waiting.signal).then(
				(bytes) => [[name, bytes] as const],
				() => []
			)
		)
	);
	clearTimeout(timer);
	return Object.fromEntries(clips.flat());
}

/** Fetches the room at `path`, which the figure never waits for, and hands its bytes to `arrived`; no path, or a room that does not come, shows none. */
function fetchRoom(path: string | undefined, signal: AbortSignal, arrived: (bytes: Uint8Array) => void): void {
	if (path === undefined) return;
	void fetchBytes(path, signal).then(arrived, () => undefined);
}

/**
 * The `frame` verb of the figure mounted on `canvas`: it hands the figure the kept framing once its loop has started, and each later one as
 * it comes; a framing that reaches a figure before that is drawn with no ease. The loop starts when the viewport observer `mount` made on
 * the canvas reports. Observers report together but in no set order, so only the animation frame after another one's report is past it.
 */
function framingOnceLooping(figure: FigureHandle, canvas: HTMLCanvasElement, facts: LookFacts): LookAttempt['frame'] {
	let looping = false;
	new IntersectionObserver((_, observer) => {
		observer.disconnect();
		requestAnimationFrame(() => {
			looping = true;
			if (facts.framing !== undefined) figure.frame(facts.framing);
		});
	}).observe(canvas);
	return (name) => {
		if (looping) figure.frame(name);
	};
}

/** Hands the mounted figure what the app said while it mounted, but the framing; it drops the room it already has. */
function handOver(figure: FigureHandle, facts: LookFacts, room: Uint8Array | undefined): void {
	if (room !== undefined) figure.room(room);
	figure.listen(facts.speaker);
	figure.speak(facts.sentence);
	figure.think(facts.thinking);
}

/** The verbs a figure look hands to its figure. The step calls them only once the look told `shown`, when the figure is there. A figure has no voice to mute. */
function figureVerbs(figure: () => FigureHandle): Pick<LookAttempt, 'think' | 'listen' | 'speak' | 'gesture' | 'mute'> {
	return {
		think: (working) => figure().think(working),
		listen: (speaker) => figure().listen(speaker),
		speak: (sentence) => figure().speak(sentence),
		gesture: (name) => figure().gesture(name),
		mute: () => {}
	};
}

/**
 * The try of a figure look, with `load` as the load of the drawing code, the seam through which a test controls when it ends: fetches the
 * look's files, loads the code and mounts the figure into a canvas of its own in the host. A returning figure is drawn there out of sight
 * until it is proven.
 */
export function figureLookWith(load: DrawingLoad): LookStart<FigureLook> {
	return (host, look, facts, tell, returning) => {
		const fetching = new AbortController();
		const awaitingClips = new AbortController();
		let canvas: HTMLCanvasElement | undefined;
		let figure: FigureHandle | undefined;
		let frame: LookAttempt['frame'] | undefined;
		let over = false;

		const release = () => {
			over = true;
			fetching.abort();
			awaitingClips.abort();
			figure?.dispose();
			canvas?.remove();
		};
		const end = (reason: LookEnd) => {
			if (over) return;
			release();
			tell.ended(reason);
		};
		const draw = async () => {
			let roomBytes: Uint8Array | undefined;
			fetchRoom(look.room, fetching.signal, (bytes) => {
				roomBytes = bytes;
				figure?.room(bytes);
			});
			const [bytes, gestures, { mount }] = await Promise.all([fetchBytes(look.path, fetching.signal), fetchClips(look.gestures, awaitingClips), load()]);
			if (over) return;
			canvas = host.appendChild(document.createElement('canvas'));
			const reveal = hideUntilShown(canvas);
			let prove!: () => void;
			const proven = new Promise<void>((resolve) => (prove = resolve));
			const mounted = await mount(canvas, bytes, {
				gestures,
				framing: facts.framing,
				room: roomBytes,
				onSignal: (signal) => {
					if (signal !== figureSignal.drawn) end(signal);
				},
				onProven: prove
			});
			// The one branch that frees a figure whose mount resolved after its look was over, by an ending or by a stop.
			if (over) return mounted.dispose();
			figure = mounted;
			// A return that ends or is stopped before its figure is proven waits here for good.
			if (returning) await proven;
			handOver(mounted, facts, roomBytes);
			frame = framingOnceLooping(mounted, canvas, facts);
			reveal();
			tell.shown();
		};
		draw().catch(() => end('unloaded'));

		return { ...figureVerbs(() => figure!), carriesVoice: false, stop: release, frame: (name) => frame!(name) };
	};
}
