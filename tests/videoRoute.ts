// The app's route to an agent's video session as the browser tests script it: a real peer in the page answers the offer `watch` POSTs, so
// nothing of `watch` is imitated.
import { expect, vi } from 'vitest';
import type { Look, LookEnd, LookHandle, LookReport, VideoLook } from '../src/lookOptions.js';
import { show } from '../src/look.js';
import { appendLookHost } from './browserCanvas.js';
import type { Route } from './lookNetwork.js';
import { answeringPeer } from './videoPeer.js';

export interface VideoSession {
	/** The look an app resolves for this session. */
	readonly look: VideoLook;
	/** The route's answer at `look.path`, for `scriptFetch`: a POST makes a viewer, a DELETE deletes one. */
	readonly route: Route;
	/** How many viewers were deleted. */
	deleted(): number;
	/** Closes every viewer, as the service does when the session is over; a test ends its sessions with it too. */
	close(): void;
}

export function videoSession(path = '/looks/video'): VideoSession {
	const viewers: Awaited<ReturnType<typeof answeringPeer>>[] = [];
	let deleted = 0;
	return {
		look: { kind: 'video', path, iceServers: [] },
		async route(request) {
			if (request.method === 'DELETE') {
				deleted += 1;
				return new Response(null, { status: 204 });
			}
			const viewer = await answeringPeer(request.body as string);
			viewers.push(viewer);
			return new Response(viewer.sdp, { status: 201, headers: { Location: path } });
		},
		deleted: () => deleted,
		close: () => viewers.splice(0).forEach((viewer) => viewer.close())
	};
}

/** A route that answers only once `open` was called. */
export function heldRoute(route: Route): { route: Route; open(): void } {
	let open!: () => void;
	const opened = new Promise<void>((resolve) => (open = resolve));
	return {
		route: async (request, path) => {
			await opened;
			return route(request, path);
		},
		open
	};
}

/** Whether a person can hear the video: an enabled sound track on an unmuted element that plays. */
export function audible(video: HTMLVideoElement): boolean {
	return soundEnabled(video) && !video.muted && !video.paused;
}

/** Whether `watch` has let the video's sound out, which it does once its report of the first picture has returned. */
export function soundEnabled(video: HTMLVideoElement): boolean {
	return (video.srcObject as MediaStream).getAudioTracks().some((track) => track.enabled);
}

export const shown = (look: Look): LookReport => ({ state: 'shown', look, carriesVoice: look.kind === 'video' });
export const ended = (look: Look, reason: LookEnd, wasShown = false): LookReport => ({ state: 'ended', look, reason, wasShown });

/** A step of `show` over `looks` on a host of its own, with what it told; `onReport` hears each report as the app would. */
export function showReported(looks: readonly Look[], onReport: (report: LookReport, host: HTMLElement, step: LookHandle) => void = () => {}) {
	const host = appendLookHost();
	const reports: LookReport[] = [];
	const step: LookHandle = show(host, looks, {
		onReport: (report) => {
			reports.push(report);
			onReport(report, host, step);
		}
	});
	return {
		host,
		step,
		reports,
		video: () => host.querySelector('video')!,
		/** The tags of the elements in the host. */
		elements: () => [...host.children].map((child) => child.tagName),
		/** Waits until the reports are `expected`. */
		reported: (...expected: LookReport[]) => vi.waitFor(() => expect(reports).toEqual(expected), { timeout: 20_000 })
	};
}
