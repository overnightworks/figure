/**
 * Keeps a look's element out of sight and out of the host's layout until the returned function is called, which leaves no trace of it.
 * Opacity, because a video reports its first picture only when the browser paints it, and WebKit paints none that is `visibility: hidden`.
 */
export function hideUntilShown(element: HTMLElement): () => void {
	Object.assign(element.style, { position: 'absolute', inset: '0', opacity: '0' });
	return () => element.removeAttribute('style');
}
