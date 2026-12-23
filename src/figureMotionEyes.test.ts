import { describe, expect, it } from 'vitest';
import { headShare, listeningLean, lookGain, easing, type FigurePose, type SpeakerOffset } from './figureMotion.js';
import { eyeJumpReach } from './idleMotion.js';
import { atSecond, blinkStartsOf, frameSeconds, idle, idleLife, lookAtTurn, reactionFrames, speakerAt, speaking, speakerLeft, speakerHalfwayGaze, speakerLeftLookYaw, thinking, thinkingHead, thinkingLookAtTurn, watch } from '../tests/figureMotionWatch.js';

describe('the figure motion\'s eyes', () => {
	describe('leading the head', () => {
		it.each([
			['yaw toward a speaker on the left', 'yaw', speakerLeft, speakerLeftLookYaw, (-speakerHalfwayGaze.yaw * Math.PI * headShare.listeningYaw) / 180, 0],
			['pitch toward a speaker above', 'pitch', speakerAt(0, -0.5), lookAtTurn(speakerHalfwayGaze.pitch), (-speakerHalfwayGaze.pitch * Math.PI * headShare.pitch) / 180, listeningLean.head]
		] as const)('has the look-at at 90 percent of its settled angle in %s while the head\'s turn is below half of its own', (_name, axis, speaker, settledLook, settledHead, leanPitch) => {
			const eyes = idleLife(100);
			const poses = watch(100, () => idle, false, () => speaker);
			const resting = watch(100, () => idle);
			const arrived = poses.findIndex((pose, frame) => (pose.look[axis] - eyes[frame]!.eyes[axis]) / settledLook >= 0.9);
			const lean = leanPitch * (1 - Math.exp(-easing.lean * (arrived - reactionFrames + 1) * frameSeconds));
			const turned = poses[arrived]!.head[axis] - resting[arrived]!.head[axis] - (axis === 'pitch' ? lean : 0);

			expect(arrived).toBeGreaterThanOrEqual(0);
			expect(turned / settledHead).toBeLessThan(0.5);
		});

		it('has the look-at at 90 percent of the thinking look while the head\'s turn is below half of its own', () => {
			const poses = watch(100, () => thinking);
			const resting = watch(100, () => idle);
			const arrived = poses.findIndex((pose) => pose.look.yaw / thinkingLookAtTurn.yaw >= 0.9);

			expect(arrived).toBeGreaterThanOrEqual(0);
			expect((poses[arrived]!.head.yaw - resting[arrived]!.head.yaw) / thinkingHead.yaw).toBeLessThan(0.5);
		});

	});

	/** A speaker at the half viewport's edge to the right, and one near the middle: the gaze's goal shifts by 40 degrees and by 8. */
	const farSpeaker: SpeakerOffset = speakerAt(1, 0);
	const nearSpeaker: SpeakerOffset = speakerAt(0.2, 0);
	/** The blinks of a run as the first frame of each and the first frame after it. */
	function blinksOf(poses: FigurePose[]): { start: number; end: number }[] {
		return blinkStartsOf(poses).map((start) => ({ start, end: start + poses.slice(start).findIndex((pose) => pose.blink === 0) }));
	}
	/** The blinks of the idle figure and the first wait of more than 5 seconds from one blink to the next: `at(seconds)` is the frame that many seconds after the first of the two ended. */
	function quietMoment() {
		const blinks = blinksOf(watch(20000, () => idle));
		const wait = blinks.findIndex((blink, index) => index > 0 && (blink.start - blinks[index - 1]!.end) * frameSeconds > 5);
		return { blinks, wait, at: (secondsAfter: number) => blinks[wait - 1]!.end + Math.round(secondsAfter / frameSeconds) };
	}
	const speakerFrom = (from: number, speaker: SpeakerOffset) => (frame: number) => (frame >= from ? speaker : null);

	it('brings the next blink forward to a far shift of the gaze', () => {
		const { blinks, wait, at } = quietMoment();
		const from = at(2.5);
		const blinking = blinksOf(watch(blinks[wait]!.end + 100, () => idle, false, speakerFrom(from, farSpeaker)));

		expect(wait).toBeGreaterThan(0);
		expect(blinking[wait]!.start - (from + reactionFrames)).toBeLessThanOrEqual(3);
		expect(blinking[wait]!.start).toBeGreaterThan(from);
		expect(blinking[wait]!.start).toBeLessThan(blinks[wait]!.start);
	});

	it('does not bring the next blink forward to a small shift of the gaze', () => {
		const { blinks, wait, at } = quietMoment();
		const length = blinks[wait]!.end + 100;

		expect(blinksOf(watch(length, () => idle, false, speakerFrom(at(2.5), nearSpeaker)))).toEqual(blinks.slice(0, wait + 1));
	});

	it('does not bring a blink forward under reduced motion', () => {
		const { blinks, wait, at } = quietMoment();
		const length = blinks[wait]!.end + 100;

		expect(blinksOf(watch(length, () => idle, true, speakerFrom(at(2.5), farSpeaker)))).toEqual(blinksOf(watch(length, () => idle, true)));
	});

	it('makes no second blink for a second far shift inside the 2 seconds after the brought-forward blink ended', () => {
		const { at } = quietMoment();
		const from = at(2.5);
		const shifted = (frame: number): SpeakerOffset => (speakerAt(frame < from + 100 ? 1 : -1, 0));
		const blinks = blinksOf(watch(from + 150, () => idle, false, (frame) => (frame >= from ? shifted(frame) : null)));

		expect(blinks.filter((blink) => blink.start >= from)).toHaveLength(1);
	});

	it('jumps the eyes a little now and then while it listens, within their reach, and the head does not follow them', () => {
		const poses = watch(6000, () => idle, false, () => speakerLeft).slice(atSecond(10));
		const steps = poses.slice(1).map((pose, index) => ({ look: Math.abs(pose.look.yaw - poses[index]!.look.yaw), head: Math.abs(pose.head.yaw - poses[index]!.head.yaw) }));
		const jumping = steps.filter((step) => step.look > 0.2);

		expect(jumping.length).toBeGreaterThan(20);
		jumping.forEach((step) => expect(step.head).toBeLessThan(3e-4));
		poses.forEach((pose) => expect(Math.abs(pose.look.yaw - speakerLeftLookYaw)).toBeLessThanOrEqual(eyeJumpReach.yaw + 1e-3));
	});

	it('holds the thinking look with no jump of the eyes', () => {
		const poses = watch(3000, () => thinking).slice(atSecond(3));

		poses.forEach((pose) => {
			expect(pose.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 6);
			expect(pose.look.pitch).toBeCloseTo(thinkingLookAtTurn.pitch, 6);
		});
	});

	it('jumps the eyes less while the agent speaks than at rest, and still a little', () => {
		const glances = idleLife(6000).map((pose) => pose.glance);
		const steady = (frame: number) => glances.slice(frame - 60, frame + 1).every((glance) => glance.yaw === glances[frame]!.yaw && glance.pitch === glances[frame]!.pitch);
		const deviation = (pose: FigurePose, frame: number) => Math.abs(pose.look.yaw - glances[frame]!.yaw * lookGain);
		const idling = watch(6000, () => idle);
		const speakingNow = watch(6000, () => speaking);
		const frames = idling.flatMap((pose, frame) => (frame >= 60 && steady(frame) && deviation(pose, frame) > 0.5 ? [frame] : []));

		expect(frames.length).toBeGreaterThan(100);
		frames.forEach((frame) => expect(deviation(speakingNow[frame]!, frame)).toBeLessThan(deviation(idling[frame]!, frame)));
		expect(frames.some((frame) => deviation(speakingNow[frame]!, frame) > 0.1)).toBe(true);
	});
});
