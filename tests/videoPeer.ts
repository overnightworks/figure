// The video service's side of a viewer as the browser tests play it: a real peer that answers the offer `watch` sends.

/**
 * Answers `offer` with a peer in this page that sends a moving picture and a tone, and gives the answer's SDP and the end of the viewer.
 * It names nothing outside itself, so a Playwright test can run it in a page of its own.
 */
export async function answeringPeer(offer: string): Promise<{ readonly sdp: string; close(): void }> {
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
	const tracks = { audio: sound.stream.getAudioTracks()[0]!, video: canvas.captureStream(25).getVideoTracks()[0]! };
	const peer = new RTCPeerConnection();
	await peer.setRemoteDescription({ type: 'offer', sdp: offer });
	for (const transceiver of peer.getTransceivers()) {
		transceiver.direction = 'sendonly';
		await transceiver.sender.replaceTrack(tracks[transceiver.receiver.track.kind as 'audio' | 'video']);
	}
	const gathered = new Promise<void>((resolve) => (peer.onicecandidate = ({ candidate }) => candidate ?? resolve()));
	await peer.setLocalDescription(await peer.createAnswer());
	await gathered;
	return {
		sdp: peer.localDescription!.sdp,
		close() {
			peer.close();
			clearInterval(painting);
			void context.close();
		}
	};
}
