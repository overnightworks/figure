// The app's route to an agent's video session as the browser tests script it: a real peer in the page answers the offer `watch` POSTs and
// sends a moving picture and a tone, so nothing of `watch` is imitated.
import { expect, vi } from 'vitest';
import type { Look, LookEnd, LookHandle, LookReport, VideoLook } from '../src/lookOptions.js';
import { show } from '../src/look.js';
import { appendLookHost } from './browserCanvas.js';
import type { Route } from './lookNetwork.js';

export interface VideoSession {
	/** The look an app resolves for this session. */
	readonly look: VideoLook;
	/** The route's answer at `look.path`, for `scriptFetch`: a POST makes a viewer, a DELETE deletes one. */
	readonly route: Route;
	/** How many viewers were asked for, and how many were deleted. */
	viewers(): number;
	deleted(): number;
	/** Closes every viewer's peer, as the service does when the session is over. */
	close(): void;
	/** Closes the viewers and stops the picture and the tone. */
	end(): void;
}

function sendingTracks() {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 128;
	const pen = canvas.getContext('2d')!;
	let hue = 0;
	const painting = setInterval(() => {
		pen.fillStyle = `hsl(${(hue += 7) % 360} 90% 50%)`;
		pen.fillRect(0, 0, canvas.width, canvas.height);
	}, 40);
	const context = new AudioContext();
	const tone = context.createOscillator();
	const sound = context.createMediaStreamDestination();
	tone.connect(sound);
	tone.start();
	return {
		of: { audio: sound.stream.getAudioTracks()[0]!, video: canvas.captureStream(25).getVideoTracks()[0]! },
		stop: () => {
			clearInterval(painting);
			void context.close();
		}
	};
}

export function videoSession(path = '/looks/video'): VideoSession {
	const peers: RTCPeerConnection[] = [];
	let tracks: ReturnType<typeof sendingTracks> | undefined;
	let viewers = 0;
	let deleted = 0;
	const close = () => peers.splice(0).forEach((peer) => peer.close());
	return {
		look: { kind: 'video', path, iceServers: [] },
		async route(request) {
			if (request.method === 'DELETE') {
				deleted += 1;
				return new Response(null, { status: 204 });
			}
			viewers += 1;
			tracks ??= sendingTracks();
			const peer = new RTCPeerConnection();
			peers.push(peer);
			await peer.setRemoteDescription({ type: 'offer', sdp: request.body as string });
			for (const transceiver of peer.getTransceivers()) {
				transceiver.direction = 'sendonly';
				await transceiver.sender.replaceTrack(tracks.of[transceiver.receiver.track.kind as 'audio' | 'video']);
			}
			const gathered = new Promise<void>((resolve) => (peer.onicecandidate = ({ candidate }) => candidate ?? resolve()));
			await peer.setLocalDescription(await peer.createAnswer());
			await gathered;
			return new Response(peer.localDescription!.sdp, { status: 201, headers: { Location: path } });
		},
		viewers: () => viewers,
		deleted: () => deleted,
		close,
		end() {
			close();
			tracks?.stop();
		}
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
