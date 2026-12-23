// The page's `fetch` as the look tests script it: a scripted path answers bytes, a status, never, a failed request or as a route of its own, and every other URL goes to the browser's own.
import { vi } from 'vitest';

/** A path that answers each request by what it asks, as a route does that makes something and deletes it. */
export type Route = (request: RequestInit, path: string) => Response | Promise<Response>;

/** What a scripted path answers: bytes, at once or once the promise resolves; a status with no body; `never`; `offline`, a request that fails; or as a route. */
export type Answer = Uint8Array | Promise<Uint8Array> | number | 'never' | 'offline' | Route;

export interface LookNetwork {
	/** Whether `path` has been requested. */
	requested(path: string): boolean;
	/** Whether the request for `path` was aborted. */
	aborted(path: string): boolean;
	/** To which origins the request for `path` carries the page's cookies, or `undefined` when it has not been requested. */
	credentials(path: string): RequestCredentials | undefined;
}

/** An answer the test gives when it chooses: the path hands out `bytes`, which resolve with what `answer` is called with. */
export function heldAnswer(): { bytes: Promise<Uint8Array>; answer(bytes: Uint8Array): void } {
	let answer!: (bytes: Uint8Array) => void;
	const bytes = new Promise<Uint8Array>((resolve) => (answer = resolve));
	return { bytes, answer };
}

/** Scripts the page's `fetch` for the paths of `answers`; `vi.restoreAllMocks` gives the browser's own back. */
export function scriptFetch(answers: Readonly<Record<string, Answer>>): LookNetwork {
	const fetchOwn = window.fetch.bind(window);
	const requests = new Map<string, Request>();
	vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
		const path = String(input);
		const answer = answers[path];
		if (answer === undefined) return fetchOwn(input, init);
		const signal = init!.signal;
		requests.set(path, new Request(path, init));
		return new Promise((resolve, reject) => {
			signal?.addEventListener('abort', () => reject(signal.reason));
			if (typeof answer === 'function') resolve(answer(init!, path));
			else if (answer === 'offline') reject(new TypeError('Failed to fetch'));
			else if (typeof answer === 'number') resolve(new Response(null, { status: answer }));
			else if (answer !== 'never') void Promise.resolve(answer).then((bytes) => resolve(new Response(bytes.slice())));
		});
	});
	return {
		requested: (path) => requests.has(path),
		aborted: (path) => requests.get(path)?.signal.aborted === true,
		credentials: (path) => requests.get(path)?.credentials
	};
}
