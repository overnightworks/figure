import type { FigureLook, LookEnd } from './lookOptions.js';
import type { LookFacts, LookStart } from './lookStep.js';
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
	const clips = await Promise.all(
		Object.entries(paths ?? {}).map(([name, path]) =>
			fetchBytes(path, waiting.signal).then(
				(bytes) => [[name, bytes] as const],
				() => []
			)
		)
	);
	clearTimeout(timer);
	return Object.fromEntries(clips.flat());
}

/** Fetches the room at `path`, which the figure never waits for, and hands its bytes to `arrived`; a room that does not come shows none. */
function fetchRoom(path: string, signal: AbortSignal, arrived: (bytes: Uint8Array) => void): void {
	void fetchBytes(path, signal).then(arrived, () => undefined);
}

/**
 * Calls `then` once the viewport has reported `canvas`. A figure's loop starts at the first report of its own observer, which `mount` made
 * before this one and which therefore reports first; a framing handed over before that is drawn with no ease.
 */
function onceViewportReports(canvas: HTMLCanvasElement, then: () => void): void {
	new IntersectionObserver((_, observer) => {
		observer.disconnect();
		then();
	}).observe(canvas);
}

/** Hands the figure mounted on `canvas` in the framing `mountedIn` what the app said while it mounted; it drops the room it already has. */
function handOver(figure: FigureHandle, canvas: HTMLCanvasElement, mountedIn: LookFacts['framing'], facts: LookFacts, room: Uint8Array | undefined): void {
	if (facts.framing !== mountedIn) onceViewportReports(canvas, () => figure.frame(facts.framing!));
	if (room !== undefined) figure.room(room);
	figure.listen(facts.speaker);
	figure.speak(facts.sentence);
	figure.think(facts.thinking);
}

/**
 * The try of a figure look, with `load` as the load of the drawing code, the seam through which a test controls when it ends: fetches the
 * look's files, loads the code and mounts the figure into a canvas of its own in the host.
 */
export function figureLookWith(load: DrawingLoad): LookStart {
	return (host, look, facts, tell) => {
		const fetching = new AbortController();
		const awaitingClips = new AbortController();
		let canvas: HTMLCanvasElement | undefined;
		let figure: FigureHandle | undefined;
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
			if (look.room !== undefined) {
				fetchRoom(look.room, fetching.signal, (bytes) => {
					roomBytes = bytes;
					figure?.room(bytes);
				});
			}
			const [bytes, gestures, { mount }] = await Promise.all([fetchBytes(look.path, fetching.signal), fetchClips(look.gestures, awaitingClips), load()]);
			if (over) return;
			canvas = host.appendChild(document.createElement('canvas'));
			const framing = facts.framing;
			const mounted = await mount(canvas, bytes, {
				gestures,
				framing,
				room: roomBytes,
				onSignal: (signal) => {
					if (signal !== figureSignal.drawn) end(signal);
				}
			});
			// The one branch that frees a figure whose mount resolved after its look was over, by an ending or by a stop.
			if (over) return mounted.dispose();
			figure = mounted;
			handOver(mounted, canvas, framing, facts, roomBytes);
			tell.shown();
		};
		draw().catch(() => end('unloaded'));

		// The verbs come only once the look told `shown`, when the figure is there.
		return {
			stop: release,
			think: (working) => figure!.think(working),
			listen: (speaker) => figure!.listen(speaker),
			speak: (sentence) => figure!.speak(sentence),
			gesture: (name) => figure!.gesture(name),
			frame: (name) => figure!.frame(name)
		};
	};
}
