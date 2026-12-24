import { hideUntilShown } from './hideUntilShown.js';
import type { LookEnd, VideoLook } from './lookOptions.js';
import type { LookStart } from './lookStep.js';

/** The load of the code that shows a video session. */
export type WatchLoad = () => Promise<Pick<typeof import('overnightworks-video-browser'), 'watch'>>;

/** Loads video's browser package, which an app that shows video looks installs; asking again gets the load the browser already holds. */
export const loadWatch: WatchLoad = () => import('overnightworks-video-browser');

const dropped = () => {};

/**
 * The try of a video look, with `load` as the load of video's package, the seam through which a test controls when it ends. `watch` appends
 * its `<video>` to the host, holds the start's time limit and lets no sound out before its report of the first picture has returned.
 */
export function videoLookWith(load: WatchLoad): LookStart<VideoLook> {
	return (host, look, facts, tell) => {
		let over = false;
		let stopWatching = dropped;
		let video: HTMLVideoElement;
		let reveal: () => void;

		const release = () => {
			over = true;
			stopWatching();
		};
		const end = (reason: LookEnd) => {
			if (over) return;
			release();
			tell.ended(reason);
		};
		const mute = (muted: boolean) => {
			video.muted = muted;
			// A browser that does not allow the sound pauses the picture inside the assignment, and refuses this `play()`. No other pause is
			// watched: a browser that pauses a hidden page's picture plays it again itself, and a person's own pause is theirs.
			if (!muted && video.paused) video.play().catch(() => end('closed'));
		};
		const show = () => {
			video.muted = facts.muted;
			// Unmuted while it loaded, on a page that may not sound: the look before it stays.
			if (!facts.muted && video.paused) return end('closed');
			reveal();
			tell.shown();
		};
		const begin = async () => {
			const { watch } = await load();
			if (over) return;
			const watching = watch(host, look.path, [...look.iceServers], (state) => {
				if (state === 'drawn') show();
				if (state !== 'ended') return;
				// `watch` tells its end before its element leaves.
				video.remove();
				end('closed');
			});
			stopWatching = () => watching.stop();
			video = host.lastElementChild as HTMLVideoElement;
			// Before `watch` calls `play()`, which a page without a user's gesture may only do muted.
			video.muted = facts.muted;
			reveal = hideUntilShown(video);
		};
		begin().catch(() => end('unloaded'));

		return { carriesVoice: true, stop: release, mute, think: dropped, listen: dropped, speak: dropped, gesture: dropped, frame: dropped };
	};
}
