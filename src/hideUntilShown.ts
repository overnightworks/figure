/**
 * Keeps a look's element out of sight and out of the host's layout until the returned function is called, which leaves no trace of it.
 * Opacity, because a video reports its first picture only when the browser paints it, and WebKit paints none that is `visibility: hidden`.
 * Just above 0, because Chromium stops drawing a canvas at 0, and a figure proven out of sight must cost its frames what it costs in sight.
 */
export function hideUntilShown(element: HTMLElement): () => void {
	Object.assign(element.style, { position: 'absolute', inset: '0', opacity: '0.01' });
	return () => element.removeAttribute('style');
}
