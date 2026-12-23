// What the figure motion's tests share to watch a figure frame by frame: a seeded source of chance, the facts, and the poses of a run.
import { createFigureMotion, headShare, lookGain, lookReachDegrees, manner, speakerGazeReach, type FigureFacts, type FigurePose, type SpeakerOffset } from '../src/figureMotion.js';
import { gestureClips } from '../src/gestureClips.js';
import type { FigureGesture } from '../src/gestures.js';
import { createIdleMotion, type Interval } from '../src/idleMotion.js';
import { handAfterSeconds, thinkingPoses } from '../src/thinkingPoses.js';
import type { VowelWeights } from '../src/vowelWeights.js';

/** The clip a gesture starts with when the figure plays its own. */
export const ownClip = (name: FigureGesture) => gestureClips[name];

/** A small seeded source of numbers in [0, 1) (mulberry32), so a run is the same every time. */
export function seededRandom(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
}

export const seed = 7;
export const frameSeconds = 0.01;
export const idle: FigureFacts = { thinking: false, speaking: false };
export const thinking: FigureFacts = { thinking: true, speaking: false };
export const speaking: FigureFacts = { thinking: false, speaking: true };
export const thinkingAndSpeaking: FigureFacts = { thinking: true, speaking: true };

/** A source of chance that draws the middle of every range: a manner that leans nowhere, the chin pose for the first thought and every time in the middle of its range. */
export const middling = () => 0.5;
const middleOf = ([minimum, maximum]: Interval) => (minimum + maximum) / 2;
/** The frames a figure drawing from `middling` takes to show a thought or turn to a new speaker. */
export const reactionFrames = Math.round((middleOf(manner.reactionSeconds) + middleOf(manner.reactionJitter)) / frameSeconds);
/** The frames after which such a figure's thought raises the hand. */
export const handFrames = Math.round(middleOf(handAfterSeconds) / frameSeconds);
/** The motion of a figure whose idle life draws from the shared seed and whose manner and states draw from `states`. */
export const motionOf = (states: () => number = middling) => createFigureMotion(seededRandom(seed), states, ownClip);
/** A speaker at `across` and `down`, the same one wherever it moves unless `who` says another. */
export const speakerAt = (across: number, down: number, who: object = someone): SpeakerOffset => ({ who, across, down });
const someone = {};

/** A speaker at the picture's full reach to the left, in half-viewport shares from the canvas's centre. */
export const speakerLeft = speakerAt(-0.5, 0);
/** Where the look-at turns, in degrees, for a gaze of `gazeDegrees`: `lookGain` times it, and no further than the look's reach either way. */
export const lookAtTurn = (gazeDegrees: number): number => Math.max(-lookReachDegrees, Math.min(lookReachDegrees, gazeDegrees * lookGain));
/** The picture's chin pose, in the units the pose uses: the look-at turning to the thinking gaze. */
export const thinkingLookAtTurn = { yaw: lookAtTurn(thinkingPoses.chin.gaze.yaw), pitch: lookAtTurn(thinkingPoses.chin.gaze.pitch) };
/** The gaze, in degrees, toward a speaker half a viewport to one side and half above: half the reach in each axis, the yaw to the right and the pitch up. */
export const speakerHalfwayGaze = { yaw: 0.5 * speakerGazeReach.yaw, pitch: 0.5 * speakerGazeReach.pitch };
/** The look-at's yaw toward `speakerLeft`, whose gaze is the halfway yaw to the left. */
export const speakerLeftLookYaw = lookAtTurn(-speakerHalfwayGaze.yaw);
/** The head's own turn at the picture's chin pose with the sway at rest: the head's share of the gaze's yaw and of its pitch, in radians. */
export const thinkingHead = { yaw: (thinkingPoses.chin.gaze.yaw * Math.PI * headShare.yaw) / 180, pitch: (-thinkingPoses.chin.gaze.pitch * Math.PI * headShare.pitch) / 180, roll: 0 };

/** The poses of a figure given `factsAt(frame)`, the speaker `speakerAt(frame)` and the mouth weights `mouthAt(frame)` for `frames` frames of 10 ms, while the page asks for reduced motion or not; its manner and states draw from `states`. */
export function watch(
	frames: number,
	factsAt: (frame: number) => FigureFacts,
	reducedMotion = false,
	speakerAt: (frame: number) => SpeakerOffset | null = () => null,
	mouthAt: (frame: number) => VowelWeights | null = () => null,
	states: () => number = middling
): FigurePose[] {
	const motion = motionOf(states);
	return Array.from({ length: frames }, (_, frame) => motion.advance(factsAt(frame), frameSeconds, reducedMotion, speakerAt(frame), mouthAt(frame)));
}

export function atSecond(seconds: number): number {
	return Math.round(seconds / frameSeconds) - 1;
}

/** The frames in which a blink starts: the weight rises from none. */
export function blinkStartsOf(poses: FigurePose[]): number[] {
	return poses.flatMap((pose, frame) => (pose.blink > 0 && (frame === 0 || poses[frame - 1]!.blink === 0) ? [frame] : []));
}

/** The idle life of the figure of `seed` (the shared seed unless one is given), frame by frame, which a figure that is not listening lives the same way. */
export function idleLife(frames: number, from = seed) {
	const idleMotion = createIdleMotion(seededRandom(from));
	return Array.from({ length: frames }, () => idleMotion.advance(frameSeconds, false));
}
