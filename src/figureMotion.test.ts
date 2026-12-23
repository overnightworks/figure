import { describe, expect, it } from 'vitest';
import { figureMood, mouthShape, type FigureMood, type MouthShape } from './expressions.js';
import { eyeJumpReach } from './idleMotion.js';
import { createFigureMotion, easing, manner, headShare, listeningLean, lookGain, lookReachDegrees, mouthUnderMood, nod as listeningNod, speakerGazeReach, spreadPosture, turnShare, voiceNod, type FigureFacts, type FigurePose, type SpeakerOffset } from './figureMotion.js';
import { atSecond, frameSeconds, handFrames, idle, middling, motionOf, ownClip, reactionFrames, idleLife, seededRandom, speakerAt, speaking, speakerLeft, thinking, thinkingAndSpeaking, thinkingHead, thinkingLookAtTurn, lookAtTurn, speakerHalfwayGaze, speakerLeftLookYaw, watch } from '../tests/figureMotionWatch.js';
import { thinkingBlinkWeight, thinkingPoses, type ThinkingPoseName } from './thinkingPoses.js';
import type { MouthGoal } from './soundMouth.js';
import type { VowelWeights } from './vowelWeights.js';

/** The turn the thinking look adds to the head, from the picture, in radians. */
const thinkingPosture = thinkingPoses.chin.posture;
/** The idle glance reaches 14 degrees of yaw and the look-at turns lookGain times the gaze, so no glance looks further than this. */
const widestIdleLookYaw = 14 * lookGain;

/** The longest stretch, in seconds, the eyes stay closing in `poses`. */
function longestBlinkSeconds(poses: FigurePose[]): number {
	let longest = 0;
	let run = 0;
	poses.forEach((pose) => {
		run = pose.blink > 0 ? run + 1 : 0;
		longest = Math.max(longest, run);
	});
	return longest * frameSeconds;
}

/** The forward pitch of each pose's posture, in radians: a nod is all of it while the figure listens. */
function pitchesOf(poses: FigurePose[]): number[] {
	return poses.map((pose) => pose.posture.pitch);
}

/** The times, in seconds, of the frames where a nod's pitch rises from none: a nod starts on the frame before its first positive pitch. */
function nodStartsOf(pitches: number[]): number[] {
	return pitches.flatMap((pitch, frame) => (pitch > 0 && pitches[frame - 1] === 0 ? [(frame + 1) * frameSeconds] : []));
}

describe('the figure motion', () => {
	it('shows the thinking look once the agent thinks, though the idle glance looks elsewhere', () => {
		const glancing = watch(3000, () => idle);
		const poses = watch(1500, () => thinking);

		expect(glancing.some((pose) => Math.abs(pose.look.yaw) > 5)).toBe(true);
		expect(poses.at(-1)!.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 1);
		expect(poses.at(-1)!.look.pitch).toBeCloseTo(thinkingLookAtTurn.pitch, 1);
	});

	it('eases the head into the thinking turn as the picture does, a share of 1 - e^(-rate t) after t seconds at the thinking rate', () => {
		const poses = watch(300, () => thinking);

		[0.25, 0.5, 1].forEach((seconds) => {
			const share = 1 - Math.exp(-easing.thinking * seconds);
			const { posture } = poses[reactionFrames + atSecond(seconds)]!;
			expect(posture.yaw).toBeCloseTo(thinkingPosture.yaw * share, 3);
			expect(posture.pitch).toBeCloseTo(thinkingPosture.pitch * share, 3);
			expect(posture.roll).toBeCloseTo(thinkingPosture.roll * share, 3);
		});
	});

	it('turns the head by the picture\'s values once the look has settled, with the sway at rest', () => {
		const { head, posture } = watch(2000, () => thinking, true).at(-1)!;

		expect(head.yaw).toBeCloseTo(thinkingHead.yaw, 3);
		expect(head.pitch).toBeCloseTo(thinkingHead.pitch, 3);
		expect(head.roll).toBeCloseTo(thinkingHead.roll, 3);
		expect(posture.yaw).toBeCloseTo(thinkingPosture.yaw, 3);
		expect(posture.pitch).toBeCloseTo(thinkingPosture.pitch, 3);
		expect(posture.roll).toBeCloseTo(thinkingPosture.roll, 3);
	});

	it('eases the head toward the thinking gaze at the yaw rate and does not jump to it, a share of 1 - e^(-rate t) after t seconds', () => {
		const resting = watch(200, () => idle);
		const poses = watch(200, () => thinking);

		[0.01, 0.25, 0.5, 1].forEach((seconds) => {
			const frame = reactionFrames + atSecond(seconds);
			expect(poses[frame]!.head.yaw - resting[frame]!.head.yaw).toBeCloseTo(thinkingHead.yaw * (1 - Math.exp(-easing.yaw * seconds)), 6);
		});
	});

	it('returns to the idle look when the agent stops thinking: no posture and a gaze within the idle glance\'s reach', () => {
		const neverThought = watch(3000, () => idle);
		const thought = watch(3000, (frame) => (frame < 1000 ? thinking : idle));

		expect(thought.slice(atSecond(15)).every((pose) => Math.abs(pose.look.yaw) <= widestIdleLookYaw + eyeJumpReach.yaw + 1e-9)).toBe(true);
		expect(thought.at(-1)!.posture.yaw).toBeCloseTo(0, 3);
		expect(thought.at(-1)!.posture.pitch).toBeCloseTo(0, 3);
		expect(thought.at(-1)!.posture.roll).toBeCloseTo(0, 3);
		expect(thought.at(-1)!.head.roll).toBeCloseTo(neverThought.at(-1)!.head.roll, 3);
	});

	it('suppresses the idle glance while thinking and glances again after', () => {
		const poses = watch(3000, (frame) => (frame < 1500 ? thinking : idle));
		const whileThinking = poses.slice(atSecond(3), 1500);
		const after = poses.slice(1500);

		whileThinking.forEach((pose) => expect(pose.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 1));
		expect(after.some((pose) => Math.abs(pose.look.yaw) > 5 && Math.abs(pose.look.yaw) <= widestIdleLookYaw + eyeJumpReach.yaw)).toBe(true);
	});

	it('blinks at the thinking share of its idle weight while thinking, starting at the same instants as when idle', () => {
		const idling = watch(6000, () => idle);
		const thought = watch(6000, () => thinking);

		expect(idling.some((pose) => pose.blink > 0.9)).toBe(true);
		thought.forEach((pose, frame) => expect(pose.blink).toBeCloseTo(idling[frame]!.blink * thinkingBlinkWeight, 9));
	});

	it('reaches the thinking pose at once under reduced motion, holds it, and leaves it at once', () => {
		const poses = watch(30, (frame) => (frame < 10 ? idle : frame < 20 ? thinking : idle), true);

		expect(poses[9]!.look.yaw).toBe(0);
		[10, 19].forEach((frame) => {
			expect(poses[frame]!.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 6);
			expect(poses[frame]!.look.pitch).toBeCloseTo(thinkingLookAtTurn.pitch, 6);
			expect(poses[frame]!.head.yaw).toBeCloseTo(thinkingHead.yaw, 3);
			expect(poses[frame]!.posture.yaw).toBeCloseTo(thinkingPosture.yaw, 6);
			expect(poses[frame]!.posture.roll).toBeCloseTo(thinkingPosture.roll, 6);
		});
		expect(poses[20]!.look.yaw).toBe(0);
		expect(poses[20]!.posture.roll).toBe(0);
	});

	it('keeps breath, sway, glance and the eyes\' jumps off under reduced motion, thinking or not', () => {
		[idle, thinking].forEach((facts) => {
			const poses = watch(600, () => facts, true);

			expect(new Set(poses.slice(atSecond(2)).map((pose) => pose.look.yaw)).size).toBe(1);
			expect(new Set(poses.slice(atSecond(2)).map((pose) => pose.look.pitch)).size).toBe(1);
			expect(new Set(poses.slice(atSecond(2)).map((pose) => pose.breath))).toEqual(new Set([0]));
			expect(poses.slice(atSecond(2)).every((pose) => Math.abs(pose.head.yaw - poses.at(-1)!.head.yaw) < 1e-9)).toBe(true);
		});
	});

	it('blinks more slowly under reduced motion while thinking, as it does when idle', () => {
		expect(longestBlinkSeconds(watch(3000, () => thinking, true))).toBeGreaterThan(longestBlinkSeconds(watch(3000, () => thinking, false)) + 0.05);
	});

	it('does not restart the ease when the same fact is given again', () => {
		const given = watch(200, () => thinking);
		const motion = motionOf();
		const again = Array.from({ length: 200 }, () => motion.advance(thinking, frameSeconds, false, null, null));

		expect(again).toEqual(given);
	});

	it('counts a step longer than a tenth of a second as a tenth, so a page that was hidden does not jump', () => {
		const stepped = motionOf();
		const returned = motionOf();

		expect(returned.advance(thinking, 30, false, null, null)).toEqual(stepped.advance(thinking, 0.1, false, null, null));
	});

	it('keeps the idle motion recorded for the seed when the agent never thinks: its breath, head turn and blink at the same moments, though the eyes lead and jump on top', () => {
		const poses = watch(1650, () => idle);

		releasedIdle.forEach(({ frame, pose }) => {
			const drawn = poses[frame - 1]!;
			expect(drawn.breath).toBeCloseTo(pose.breath, 9);
			expect(drawn.blink).toBeCloseTo(pose.blink, 9);
			expect(drawn.head.yaw).toBeCloseTo(pose.head.yaw, 9);
			expect(drawn.head.pitch).toBeCloseTo(pose.head.pitch, 9);
			expect(drawn.head.roll).toBeCloseTo(pose.head.roll, 9);
			expect(Object.values(drawn.posture).every((turn) => turn === 0)).toBe(true);
		});
	});
});

describe('the figure motion while someone speaks', () => {
	it.each([
		['left', speakerAt(-0.5, 0), { yaw: lookAtTurn(-speakerHalfwayGaze.yaw), pitch: 0 }],
		['right', speakerAt(0.25, 0), { yaw: lookAtTurn(0.25 * speakerGazeReach.yaw), pitch: 0 }],
		['above', speakerAt(0, -0.5), { yaw: 0, pitch: lookAtTurn(speakerHalfwayGaze.pitch) }],
		['below', speakerAt(0, 0.25), { yaw: 0, pitch: lookAtTurn(-0.25 * speakerGazeReach.pitch) }],
		['beyond the clamp to the right and below', speakerAt(7, 3), { yaw: lookReachDegrees, pitch: lookAtTurn(-speakerGazeReach.pitch) }],
		['beyond the clamp to the left and above', speakerAt(-2, -9), { yaw: -lookReachDegrees, pitch: lookAtTurn(speakerGazeReach.pitch) }]
	])('turns the gaze toward a speaker %s by the gaze reach for the whole half viewport, and the look-at lookGain times that up to 90 degrees', (_, speaker, look) => {
		const { look: settled } = watch(10, () => idle, true, () => speaker).at(-1)!;

		expect(settled.yaw).toBeCloseTo(look.yaw, 9);
		expect(settled.pitch).toBeCloseTo(look.pitch, 9);
	});

	it('turns the head by the listening share of the gaze\'s yaw and the pitch share of its pitch, with the sway at rest', () => {
		const { head } = watch(10, () => idle, true, () => (speakerAt(-0.5, -0.5))).at(-1)!;

		expect(head.yaw).toBeCloseTo((-speakerHalfwayGaze.yaw * Math.PI * headShare.listeningYaw) / 180, 9);
		expect(head.pitch).toBeCloseTo((-speakerHalfwayGaze.pitch * Math.PI * headShare.pitch) / 180 + listeningLean.head, 9);
	});

	it('eases the head\'s yaw toward the speaker at the listening yaw rate, a share of 1 - e^(-rate t) after t seconds', () => {
		const poses = watch(300, () => idle, false, () => speakerLeft);
		const resting = watch(300, () => idle);

		[0.25, 0.5, 1].forEach((seconds) => {
			const frame = reactionFrames + atSecond(seconds);
			expect(resting[frame]!.look.yaw).toBeLessThanOrEqual(eyeJumpReach.yaw);
			expect(poses[frame]!.head.yaw - resting[frame]!.head.yaw).toBeCloseTo((-speakerHalfwayGaze.yaw * Math.PI * headShare.listeningYaw * (1 - Math.exp(-easing.listeningYaw * seconds))) / 180, 6);
		});
	});

	it('eases the head\'s pitch toward the speaker at the pitch rate as it does for any gaze, under the lean', () => {
		const poses = watch(100, () => idle, false, () => (speakerAt(0, -0.5)));
		const resting = watch(100, () => idle);
		const seconds = 0.5;
		const frame = reactionFrames + atSecond(seconds);
		const lean = listeningLean.head * (1 - Math.exp(-easing.lean * seconds));

		expect(poses[frame]!.head.pitch - resting[frame]!.head.pitch - lean).toBeCloseTo((-speakerHalfwayGaze.pitch * Math.PI * headShare.pitch * (1 - Math.exp(-easing.pitch * seconds))) / 180, 6);
	});

	it('leans in at the lean ease rate: the head by the head lean, the spine and the chest by the trunk lean each at full weight', () => {
		const leaning = watch(1000, () => idle, true, () => speakerLeft);
		const eased = watch(300, () => idle, false, () => speakerLeft);
		const resting = watch(300, () => idle);

		expect(leaning[0]!.trunkLean).toBeCloseTo(listeningLean.trunk, 9);
		expect(leaning[0]!.head.pitch).toBeCloseTo(listeningLean.head, 9);
		[0.25, 0.5, 1].forEach((seconds) => {
			const frame = reactionFrames + atSecond(seconds);
			const share = 1 - Math.exp(-easing.lean * seconds);
			expect(eased[frame]!.trunkLean).toBeCloseTo(listeningLean.trunk * share, 9);
			expect(eased[frame]!.head.pitch - resting[frame]!.head.pitch).toBeCloseTo(listeningLean.head * share, 9);
		});
	});

	it('leans out at the lean ease rate and turns back once it has left the speaker that is gone', () => {
		const poses = watch(1000, () => idle, false, (frame) => (frame < 500 ? speakerLeft : null));

		expect(poses[atSecond(6)]!.trunkLean / poses[atSecond(5.5)]!.trunkLean).toBeCloseTo(Math.exp(-easing.lean * 0.5), 9);
		expect(poses.at(-1)!.trunkLean).toBeCloseTo(0, 3);
		expect(poses.at(-1)!.look.yaw).not.toBeCloseTo(speakerLeftLookYaw, 0);
	});

	it('leaves the figure as it is when nobody speaks and no lean is asked', () => {
		const poses = watch(500, () => idle);

		expect(new Set(poses.map((pose) => pose.trunkLean))).toEqual(new Set([0]));
	});

	it('shows the thinking look over a speaker and the speaker again once the thinking ends', () => {
		const poses = watch(3000, (frame) => (frame < 1500 ? thinking : idle), true, () => speakerLeft);

		expect(poses[1499]!.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 6);
		expect(poses[1499]!.look.pitch).toBeCloseTo(thinkingLookAtTurn.pitch, 6);
		expect(poses[1499]!.head.yaw).toBeCloseTo(thinkingHead.yaw, 6);
		expect(poses[1499]!.trunkLean).toBeCloseTo(0, 3);
		expect(poses[1500]!.look.yaw).toBeCloseTo(speakerLeftLookYaw, 6);
		expect(poses[1500]!.head.yaw).toBeCloseTo((-speakerHalfwayGaze.yaw * Math.PI * headShare.listeningYaw) / 180, 6);
	});

	it('keeps a speaker given while the figure thinks until the thinking ends', () => {
		const poses = watch(200, (frame) => (frame < 100 ? thinking : idle), true, (frame) => (frame < 50 ? null : speakerLeft));

		expect(poses[99]!.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 6);
		expect(poses[100]!.look.yaw).toBeCloseTo(speakerLeftLookYaw, 6);
	});

	it('keeps the idle glance off while it listens, and breath, sway and blink going', () => {
		const idling = watch(6000, () => idle);
		const listening = watch(6000, () => idle, false, () => speakerLeft);

		expect(idling.some((pose) => Math.abs(pose.look.yaw) > 5)).toBe(true);
		listening.slice(atSecond(10)).forEach((pose) => expect(Math.abs(pose.look.yaw - speakerLeftLookYaw)).toBeLessThanOrEqual(eyeJumpReach.yaw + 1e-3));
		listening.forEach((pose, frame) => expect(pose.breath).toBeCloseTo(idling[frame]!.breath, 12));
		expect(listening.findIndex((pose) => pose.blink > 0)).toBe(idling.findIndex((pose) => pose.blink > 0));
		expect(new Set(listening.slice(atSecond(10)).map((pose) => pose.head.roll)).size).toBeGreaterThan(100);
	});

	it('follows a speaker that moves, at the same easing, with no restart', () => {
		const movedAt = 600;
		const poses = watch(movedAt + 200, () => idle, false, (frame) => (frame < movedAt ? speakerLeft : speakerAt(0.5, 0)));
		const fixedRight = watch(movedAt + 200, () => idle, false, () => speakerAt(0.5, 0));
		const aSecondAfter = movedAt + atSecond(1);

		expect(poses[aSecondAfter]!.head.yaw - fixedRight[aSecondAfter]!.head.yaw).toBeCloseTo((headShare.listeningYaw * Math.PI * (-speakerGazeReach.yaw * Math.exp(-easing.listeningYaw * 1))) / 180, 6);
	});

	it('reaches the turn and the lean at once under reduced motion, holds them, follows a moved speaker at once and leaves at once', () => {
		const poses = watch(40, () => idle, true, (frame) => (frame < 10 ? null : frame < 20 ? speakerLeft : frame < 30 ? speakerAt(0.5, 0.5) : null));

		expect(poses[9]!.look.yaw).toBe(0);
		expect(poses[9]!.trunkLean).toBe(0);
		[10, 19].forEach((frame) => {
			expect(poses[frame]!.look.yaw).toBeCloseTo(speakerLeftLookYaw, 9);
			expect(poses[frame]!.trunkLean).toBeCloseTo(listeningLean.trunk, 9);
			expect(poses[frame]!.head.pitch).toBeCloseTo(listeningLean.head, 9);
		});
		[20, 29].forEach((frame) => {
			expect(poses[frame]!.look.yaw).toBeCloseTo(-speakerLeftLookYaw, 9);
			expect(poses[frame]!.look.pitch).toBeCloseTo(lookAtTurn(-speakerHalfwayGaze.pitch), 9);
		});
		expect(poses[30]!.look.yaw).toBe(0);
		expect(poses[30]!.trunkLean).toBe(0);
	});

	it('does not restart the ease when the same speaker is given again', () => {
		const given = watch(200, () => idle, false, () => speakerLeft);
		const motion = motionOf();
		const again = Array.from({ length: 200 }, () => motion.advance(idle, frameSeconds, false, speakerAt(-0.5, 0), null));

		expect(again).toEqual(given);
	});

	it('nods a drawn time after listening begins and then at gaps within the nod gap range', () => {
		const starts = nodStartsOf(pitchesOf(watch(6000, () => idle, false, () => speakerLeft)));

		expect(starts[0]).toBeGreaterThan(reactionFrames * frameSeconds + listeningNod.firstSeconds[0]);
		expect(starts[0]).toBeLessThan(reactionFrames * frameSeconds + listeningNod.firstSeconds[1] + 3 * frameSeconds);
		const gaps = starts.slice(1).map((start, index) => start - starts[index]!);
		expect(gaps.length).toBeGreaterThan(10);
		gaps.forEach((gap) => {
			expect(gap).toBeGreaterThanOrEqual(listeningNod.gapSeconds[0] - 1e-9);
			expect(gap).toBeLessThan(listeningNod.gapSeconds[1] + frameSeconds);
		});
	});

	it('holds each nod for its duration, its forward pitch a half sine peaking at its peak in the middle', () => {
		const pitches = pitchesOf(watch(600, () => idle, false, () => speakerLeft));
		const begin = pitches.findIndex((pitch) => pitch > 0);
		const end = pitches.indexOf(0, begin);
		const nod = pitches.slice(begin, end);
		const peak = Math.max(...nod);

		expect((end - begin) * frameSeconds).toBeGreaterThanOrEqual(listeningNod.durationSeconds - 2 * frameSeconds);
		expect((end - begin) * frameSeconds).toBeLessThanOrEqual(listeningNod.durationSeconds + frameSeconds);
		expect(peak).toBeCloseTo(listeningNod.peakRadians, 4);
		expect(Math.abs(nod.indexOf(peak) * frameSeconds - listeningNod.durationSeconds / 2)).toBeLessThan(frameSeconds + 1e-9);
	});

	it('gives the neck its share of a nod and the head the rest, and the head all of it where the model has no neck', () => {
		const peak = watch(600, () => idle, false, () => speakerLeft).reduce((highest, pose) => (pose.posture.pitch > highest.posture.pitch ? pose : highest));

		expect(spreadPosture(peak.posture, { neck: true, chest: true }).neck.pitch).toBeCloseTo(turnShare.neck * listeningNod.peakRadians, 4);
		expect(spreadPosture(peak.posture, { neck: true, chest: true }).head.pitch).toBeCloseTo((1 - turnShare.neck) * listeningNod.peakRadians, 4);
		expect(spreadPosture(peak.posture, { neck: false, chest: false }).head.pitch).toBeCloseTo(listeningNod.peakRadians, 4);
	});

	it('never nods under reduced motion, though it listens', () => {
		const pitches = pitchesOf(watch(6000, () => idle, true, () => speakerLeft));

		expect(new Set(pitches)).toEqual(new Set([0]));
	});

	it('never nods while it thinks or while nobody speaks', () => {
		const thinkingAlone = pitchesOf(watch(3000, () => thinking));
		const thinkingListening = pitchesOf(watch(3000, () => thinking, false, () => speakerLeft));
		const idleAlone = pitchesOf(watch(3000, () => idle));

		expect(thinkingListening).toEqual(thinkingAlone);
		expect(new Set(idleAlone)).toEqual(new Set([0]));
	});

	it('lets a nod under way die away when listening ends, and does not resume it when listening comes back', () => {
		const begin = pitchesOf(watch(600, () => idle, false, () => speakerLeft)).findIndex((pitch) => pitch > 0);
		const cut = begin + 20;
		// Listening has been left by then, and the cut nod would still be running when the figure listens again.
		const back = cut + 20;
		const returned = back + reactionFrames + atSecond(listeningNod.firstSeconds[0]);
		const pitches = pitchesOf(watch(returned, () => idle, false, (frame) => (frame < cut || frame >= back ? speakerLeft : null)));
		const dying = pitches.slice(back - 3);

		expect(dying.at(0)!).toBeGreaterThan(dying.at(1)!);
		expect(dying.at(1)!).toBeGreaterThan(0);
		dying.slice(1).forEach((pitch, index) => expect(pitch).toBeLessThanOrEqual(dying[index]!));
	});

	it.each([
		['shortest', 0, listeningNod.gapSeconds[0] * manner.nodSpacing[0]],
		['longest', 0.999999, listeningNod.gapSeconds[1] * manner.nodSpacing[1]]
	])('takes the gap between nods from the source of chance: a source giving the %s gap', (_name, share, gap) => {
		const motion = createFigureMotion(() => share, () => share, ownClip);
		const starts = nodStartsOf(Array.from({ length: 6000 }, () => motion.advance(idle, frameSeconds, false, speakerLeft, null).posture.pitch));

		expect(starts[1]! - starts[0]!).toBeCloseTo(gap, 1);
	});
});

describe('figures that differ in manner', () => {
	const figures = [1, 2, 3, 4, 5];
	const facts = (frame: number) => (frame < 600 ? thinking : idle);
	const run = (figure: number) => watch(1200, facts, false, () => null, () => null, seededRandom(figure));
	const poseNames = Object.keys(thinkingPoses) as ThinkingPoseName[];
	/** The pose a figure settled into, told by where the look-at rests. */
	const poseOf = (pose: FigurePose) => poseNames.find((name) => Math.abs(pose.look.yaw - lookAtTurn(thinkingPoses[name].gaze.yaw)) < 0.5 && Math.abs(pose.look.pitch - lookAtTurn(thinkingPoses[name].gaze.pitch)) < 0.5);
	const onsetOf = (poses: FigurePose[]) => poses.findIndex((pose) => pose.posture.yaw !== 0);

	it('start to think at different moments, in different poses, and nod first at different times, given the same facts', () => {
		const runs = figures.map(run);
		const onsets = runs.map(onsetOf);
		const firstNods = figures.map((figure) => nodStartsOf(pitchesOf(watch(600, () => idle, false, () => speakerLeft, () => null, seededRandom(figure))))[0]!);

		expect(new Set(onsets).size).toBeGreaterThanOrEqual(figures.length - 1);
		expect(Math.max(...onsets) - Math.min(...onsets)).toBeGreaterThan(15);
		onsets.forEach((onset) => {
			expect(onset).toBeGreaterThanOrEqual(10);
			expect(onset).toBeLessThanOrEqual(71);
		});
		expect(new Set(runs.map((poses) => poseOf(poses[500]!))).size).toBeGreaterThanOrEqual(3);
		expect(Math.max(...firstNods) - Math.min(...firstNods)).toBeGreaterThan(0.3);
	});

	it('do the same for the same source', () => {
		expect(run(3)).toEqual(run(3));
	});

	it('take another pose for the next thought than for the last one', () => {
		figures.forEach((figure) => {
			const poses = watch(4000, (frame) => (frame % 800 < 500 ? thinking : idle), false, () => null, () => null, seededRandom(figure));
			const shown = [400, 1200, 2000, 2800, 3600].map((frame) => poseOf(poses[frame]!));

			shown.slice(1).forEach((name, index) => expect(name).not.toBe(shown[index]));
			expect(shown).not.toContain(undefined);
		});
	});

	it('nod higher or lower by their manner', () => {
		const peaks = figures.map((figure) => Math.max(...pitchesOf(watch(600, () => idle, false, () => speakerLeft, () => null, seededRandom(figure)))));

		expect(Math.max(...peaks) - Math.min(...peaks)).toBeGreaterThan(0.01);
	});

	/** The rate, per second, of an exponential ease that `values` follows from `frame` on, told by how much shorter each step is than the one before. */
	const easeRateAt = (values: number[], frame: number) => -Math.log((values[frame + 2]! - values[frame + 1]!) / (values[frame + 1]! - values[frame]!)) / frameSeconds;

	it.each([
		['slowest', 0, manner.pace[0]],
		['quickest', 0.999999, manner.pace[1]]
	])('ease into and out of a thought and listening at their own pace: a source giving the %s', (_name, share, pace) => {
		const sway = idleLife(300).map((frame) => frame.sway.yaw);
		const runOf = (facts: FigureFacts, speaker: SpeakerOffset | null) => watch(300, (frame) => (frame < 200 ? facts : idle), false, (frame) => (frame < 200 ? speaker : null), () => null, () => share);
		const thought = runOf(thinking, null);
		const heard = runOf(idle, speakerLeft);
		const gazeYawOf = (poses: FigurePose[]) => poses.map((pose, frame) => pose.head.yaw - sway[frame]!);

		// Frame 80 is past the longest reaction, so the figure is on its way in; frame 260 is past the longest moment a state is left after.
		// A head on its way out of listening turns at the plain yaw rate, at the figure's pace.
		for (const [frame, listeningYaw] of [[80, easing.listeningYaw], [260, easing.yaw]] as const) {
			expect(easeRateAt(thought.map((pose) => pose.posture.roll), frame)).toBeCloseTo(easing.thinking * pace, 3);
			expect(easeRateAt(thought.map((pose) => pose.trunkLean), frame)).toBeCloseTo(easing.thinking * pace, 3);
			expect(easeRateAt(gazeYawOf(thought), frame)).toBeCloseTo(easing.yaw * pace, 3);
			expect(easeRateAt(gazeYawOf(heard), frame)).toBeCloseTo(listeningYaw * pace, 3);
			expect(easeRateAt(heard.map((pose) => pose.trunkLean), frame)).toBeCloseTo(easing.lean * pace, 3);
		}
	});

	it.each(['up', 'aside', 'down'] as const)('take the pose their manner prefers, %s, where an even preference would give the chin', (favourite) => {
		// The manner draws the reaction, the pace, the nod's size and spacing and then each pose's preference; all later draws are middling.
		const draws = [0.5, 0.5, 0.5, 0.5, ...poseNames.map((name) => (name === favourite ? 0.999999 : 0))];
		const poses = watch(600, () => thinking, false, () => null, () => null, () => draws.shift() ?? 0.5);

		expect(poseOf(poses.at(-1)!)).toBe(favourite);
	});
});

describe('the figure motion before a state has waited its reaction', () => {
	const restingRightArm = () => watch(1, () => idle, true)[0]!.arms.rightUpperArm;

	it('lifts no arm in a thought shorter than the hand waits', () => {
		const poses = watch(400, (frame) => (frame < handFrames - 10 ? thinking : idle));

		expect(poses.some((pose) => pose.posture.roll !== 0)).toBe(true);
		poses.forEach((pose) => expect(pose.arms.rightUpperArm).toEqual(restingRightArm()));
	});

	it.each([
		['a thought', (frame: number) => (frame < reactionFrames ? thinking : idle), () => null],
		['a speaker', () => idle, (frame: number) => (frame < reactionFrames ? speakerLeft : null)]
	])('never shows %s that ends within its reaction time', (_, factsAt, speakerAtFrame) => {
		const poses = watch(400, factsAt, false, speakerAtFrame);

		expect(poses).toEqual(watch(400, () => idle));
	});

	it('speaks from the frame the agent speaks, though a thought was on its way', () => {
		const aa: VowelWeights = { aa: 1, ih: 0, ou: 0, ee: 0, oh: 0 };
		const poses = watch(20, (frame) => (frame < 10 ? thinking : speaking), false, () => null, () => aa);

		expect(poses[9]!.mouth.aa).toBe(0);
		expect(poses[10]!.mouth.aa).toBeGreaterThan(0.2);
	});

	it('keeps looking at the old speaker until the new one has waited, then turns to it', () => {
		const other = speakerAt(0.5, 0, {});
		const poses = watch(400, () => idle, false, (frame) => (frame < 200 ? speakerLeft : other));

		expect(poses[200 + reactionFrames - 1]!.look.yaw).toBeCloseTo(poses[199]!.look.yaw, -1);
		expect(poses[200 + reactionFrames - 1]!.trunkLean).toBeGreaterThan(poses[199]!.trunkLean - 1e-9);
		expect(poses.at(-1)!.look.yaw).toBeCloseTo(-speakerLeftLookYaw, -1);
	});

	it('takes a thought that begins again while the last one eases out without a jump', () => {
		const broken = watch(900, (frame) => (frame < 300 || frame >= 330 ? thinking : idle));
		const whole = watch(900, () => thinking);
		const largestStep = (poses: FigurePose[], value: (pose: FigurePose) => number) => Math.max(...poses.slice(1).map((pose, index) => Math.abs(value(pose) - value(poses[index]!))));

		// The next pose lies farther from the one eased out of than from rest, so its steps may be up to twice a thought's own.
		[(pose: FigurePose) => pose.posture.yaw, (pose: FigurePose) => pose.posture.roll, (pose: FigurePose) => pose.arms.rightLowerArm.yaw].forEach((value) => expect(largestStep(broken, value)).toBeLessThan(2 * largestStep(whole, value)));
	});

	it('shows a pose, the hand with it, and leaves it at once under reduced motion', () => {
		const poses = watch(30, (frame) => (frame < 10 ? thinking : idle), true);

		expect(poses[0]!.arms.rightUpperArm).not.toEqual(restingRightArm());
		expect(poses[10]!.arms.rightUpperArm).toEqual(restingRightArm());
	});

	it('keeps the hand up through a thought when the page lifts reduced motion', () => {
		const motion = motionOf(middling);
		const poses = Array.from({ length: 50 }, (_, frame) => motion.advance(thinking, frameSeconds, frame < 10, null, null));

		expect(poses.at(-1)!.arms.rightUpperArm.pitch).toBeCloseTo(poses[9]!.arms.rightUpperArm.pitch, 6);
	});
});

describe('the figure motion leaving a state', () => {
	const settled = 300;
	/** Seconds as frames. */
	const framesOf = (seconds: number) => Math.round(seconds / frameSeconds);
	const rightEdge = speakerAt(1, 0, {});
	const leftEdge = speakerAt(-1, 0);
	/** The largest turn of the head in one frame from `from` on, in radians: its yaw, and its pitch with the pitch a state adds. */
	const largestTurn = (poses: FigurePose[], from: number) => ({
		yaw: Math.max(...poses.slice(from).map((pose, index) => Math.abs(pose.head.yaw - poses[from + index - 1]!.head.yaw))),
		pitch: Math.max(...poses.slice(from).map((pose, index) => Math.abs(pose.head.pitch + pose.posture.pitch - poses[from + index - 1]!.head.pitch - poses[from + index - 1]!.posture.pitch)))
	});
	/** An ordinary turn: from a speaker in one corner of the picture to one in the opposite corner. */
	const ordinary = () => largestTurn(watch(2 * settled, () => idle, false, (frame) => (frame < settled ? speakerAt(-1, -1) : speakerAt(1, 1, rightEdge.who))), settled);
	const listeningThen = (facts: FigureFacts, speaker: SpeakerOffset | null) => (from: number) =>
		watch(from + settled, (frame) => (frame < from ? idle : facts), false, (frame) => (frame < from ? leftEdge : speaker));

	it.each([
		['nobody speaks any more', listeningThen(idle, null)],
		['a thought takes over from listening', listeningThen(thinking, leftEdge)],
		['speech ends inside a thought with a speaker set', (from: number) => watch(from + settled, (frame) => (frame < from ? thinkingAndSpeaking : thinking), false, () => leftEdge)]
	])('turns the head no further in a frame than an ordinary turn does when %s', (_, runFrom) => {
		// The switch falls in the middle of a nod, where the head is furthest from rest.
		const nodding = pitchesOf(watch(600, () => idle, false, () => leftEdge)).findIndex((pitch) => pitch > 0) + framesOf(listeningNod.durationSeconds / 2);
		const limit = ordinary();

		for (const from of [settled, nodding]) {
			const turn = largestTurn(runFrom(from), from);

			expect(turn.yaw).toBeLessThanOrEqual(limit.yaw);
			expect(turn.pitch).toBeLessThanOrEqual(limit.pitch);
		}
	});

	const seeds = Array.from({ length: 60 }, (_, index) => index + 1);
	/** The seconds after `from` at which `value` first falls below what it was. */
	const secondsUntilItFalls = (poses: FigurePose[], from: number, value: (pose: FigurePose) => number): number => poses.slice(from).findIndex((pose) => value(pose) < value(poses[from - 1]!) - 1e-9) * frameSeconds;
	const ends = [
		['thinking', (frame: number) => (frame < settled ? thinking : idle), () => null, (pose: FigurePose) => Math.abs(pose.posture.roll)],
		['listening', () => idle, (frame: number) => (frame < settled ? leftEdge : null), (pose: FigurePose) => pose.trunkLean]
	] as const;

	it.each(ends)('leaves %s at a drawn moment of its own, within 0.4 seconds', (_, factsAt, speakerAtFrame, value) => {
		const moments = seeds.map((figure) => secondsUntilItFalls(watch(settled + 100, factsAt, false, speakerAtFrame, () => null, seededRandom(figure)), settled, value));

		expect(Math.min(...moments)).toBeGreaterThan(0);
		expect(Math.max(...moments)).toBeLessThanOrEqual(0.4);
		expect(Math.max(...moments) - Math.min(...moments)).toBeGreaterThan(0.2);
	});

	it.each(ends)('leaves %s sooner than it reacts to its beginning', (_, factsAt, speakerAtFrame, value) => {
		seeds.forEach((figure) => {
			const poses = watch(settled + 100, factsAt, false, speakerAtFrame, () => null, seededRandom(figure));

			expect(secondsUntilItFalls(poses, settled, value)).toBeLessThan(poses.findIndex((pose) => value(pose) > 0) * frameSeconds);
		});
	});

	it.each(ends)('leaves %s at once under reduced motion', (_, factsAt, speakerAtFrame, value) => {
		const poses = watch(settled + 1, factsAt, true, speakerAtFrame);

		expect(value(poses[settled - 1]!)).toBeGreaterThan(0);
		expect(value(poses[settled]!)).toBe(0);
	});

	it.each(ends)('gives %s way in the frame the agent speaks, also while it is being left', (_, factsAt, speakerAtFrame, value) => {
		for (const speechFrom of [settled, settled + 5]) {
			const poses = watch(speechFrom + 100, (frame) => (frame < speechFrom ? factsAt(frame) : speaking), false, speakerAtFrame);

			expect(value(poses[speechFrom]!)).toBeLessThan(value(poses[speechFrom - 1]!));
		}
	});

	it.each([
		['the thought with its pose', (frame: number) => (frame >= settled && frame < settled + 5 ? idle : thinking), () => null, () => thinking, (): SpeakerOffset | null => null],
		['listening with its nods', () => idle, (frame: number) => (frame >= settled && frame < settled + 5 ? null : leftEdge), () => idle, () => leftEdge]
	])('goes on with %s without a break when it begins again before it is left', (_, factsAt, speakerAtFrame, unbrokenFactsAt, unbrokenSpeakerAt) => {
		expect(watch(1200, factsAt, false, speakerAtFrame)).toEqual(watch(1200, unbrokenFactsAt, false, unbrokenSpeakerAt));
	});

	it('goes on listening to the old speaker while a new one that begins before it is left waits its reaction', () => {
		const poses = watch(settled + 200, () => idle, false, (frame) => (frame < settled ? leftEdge : frame < settled + 5 ? null : rightEdge));

		poses.slice(settled).forEach((pose) => expect(pose.trunkLean).toBeGreaterThanOrEqual(poses[settled - 1]!.trunkLean));
		expect(poses.at(-1)!.look.yaw).toBeGreaterThan(0);
	});

	it('does not turn back to a speaker who stopped as the thought over the listening ended', () => {
		const run = (quietFrom: number) => watch(settled + 200, (frame) => (frame < settled ? thinking : idle), false, (frame) => (frame < quietFrom ? leftEdge : null));

		// The speaker stops with the thought's end, or a moment after it while the thought is still being left.
		for (const quietFrom of [settled, settled + 5]) expect(run(quietFrom)).toEqual(run(settled - 100));
	});
});

describe('the figure motion while the agent speaks', () => {
	const stillMouth: VowelWeights = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
	const shapes = Object.values(mouthShape);
	/** Full weight on one shape, and nothing on the others. */
	const only = (shape: MouthShape): VowelWeights => ({ ...stillMouth, [shape]: 1 });
	const aa = only(mouthShape.aa);
	/** The head's forward pitch the voice adds: the pose of the mouth followed minus that of the same facts with a still mouth. */
	const nodOf = (followed: FigurePose[], still: FigurePose[]) => followed.map((pose, frame) => pose.head.pitch - still[frame]!.head.pitch);

	it('shows the idle glance and no thinking look, lean or nod while it speaks, though it thinks and someone speaks to it', () => {
		const idling = watch(3000, () => idle);
		const speakingOverAll = watch(3000, () => thinkingAndSpeaking, false, () => speakerLeft);

		speakingOverAll.forEach((pose, frame) => {
			expect(Math.abs(pose.look.yaw - idling[frame]!.look.yaw)).toBeLessThanOrEqual(eyeJumpReach.yaw);
			expect(pose.posture).toEqual(idling[frame]!.posture);
			expect(pose.trunkLean).toBe(0);
			expect(pose.blink).toBe(idling[frame]!.blink);
			expect(pose.head).toEqual(idling[frame]!.head);
		});
	});

	it('shows thinking over listening when the speaking ends, and listening once the thinking ends, in that order and at once under reduced motion', () => {
		const bothFacts = (frame: number) => (frame < 10 ? thinkingAndSpeaking : frame < 20 ? thinking : idle);
		const poses = watch(30, bothFacts, true, () => speakerLeft);

		expect(poses[9]!.look.yaw).toBe(0);
		expect(poses[9]!.posture.roll).toBe(0);
		expect(poses[10]!.look.yaw).toBeCloseTo(thinkingLookAtTurn.yaw, 6);
		expect(poses[10]!.posture.roll).toBeCloseTo(thinkingPosture.roll, 6);
		expect(poses[20]!.look.yaw).toBeCloseTo(speakerLeftLookYaw, 6);
		expect(poses[20]!.posture.roll).toBe(0);
		expect(poses[20]!.trunkLean).toBeCloseTo(listeningLean.trunk, 9);
	});

	it('shows a listening figure back after the speaking ends, with its nods', () => {
		const pitches = pitchesOf(watch(400, (frame) => (frame < 100 ? speaking : idle), false, () => speakerLeft));

		expect(new Set(pitches.slice(0, 100))).toEqual(new Set([0]));
		expect(pitches.slice(100).some((pitch) => pitch > 0)).toBe(true);
	});

	it.each(shapes)('eases the weight of %s up at the mouth rise rate: a share of 1 - e^(-rate t) after t seconds', (shape) => {
		const poses = watch(100, () => speaking, false, () => null, () => only(shape));

		[0.01, 0.03, 0.1].forEach((seconds) => {
			expect(poses[atSecond(seconds)]!.mouth[shape]).toBeCloseTo(1 - Math.exp(-easing.mouthRise * seconds), 9);
		});
		shapes.filter((other) => other !== shape).forEach((other) => expect(poses[50]!.mouth[other]).toBe(0));
	});

	it.each(shapes)('eases the weight of %s down at the mouth fall rate once the voice falls silent: a share of e^(-rate t) is left after t seconds', (shape) => {
		const poses = watch(300, () => speaking, false, () => null, (frame) => (frame < 100 ? only(shape) : null));

		expect(poses[99]!.mouth[shape]).toBeCloseTo(1, 9);
		[0.01, 0.05, 0.2].forEach((seconds) => {
			expect(poses[99 + Math.round(seconds / frameSeconds)]!.mouth[shape]).toBeCloseTo(Math.exp(-easing.mouthFall * seconds), 9);
		});
	});

	it('lets all five weights fall to zero at the falling rate when the speaking stops, though weights are still given', () => {
		const everything: VowelWeights = { aa: 0.4, ih: 0.3, ou: 0.1, ee: 0.1, oh: 0.1 };
		const poses = watch(300, (frame) => (frame < 100 ? speaking : idle), false, () => null, () => everything);

		shapes.forEach((shape) => {
			expect(poses[99]!.mouth[shape]).toBeCloseTo(everything[shape], 9);
			expect(poses[109]!.mouth[shape]).toBeCloseTo(everything[shape] * Math.exp(-easing.mouthFall * 0.1), 9);
		});
		expect(Math.max(...Object.values(poses[299]!.mouth))).toBeLessThan(1e-9);
	});

	it('closes the lips of a closing goal within 50 ms, a rate far above the ordinary fall that leaves a third of a weight', () => {
		const closing = { ...stillMouth, lipsClosed: true } as const;
		const closed = watch(200, () => speaking, false, () => null, (frame) => (frame < 100 ? aa : closing));
		const ordinary = watch(200, () => speaking, false, () => null, (frame) => (frame < 100 ? aa : stillMouth));

		expect(closed[99]!.mouth.aa).toBeCloseTo(1, 9);
		expect(closed[99 + Math.round(0.05 / frameSeconds)]!.mouth.aa).toBeLessThan(0.03);
		expect(ordinary[99 + Math.round(0.05 / frameSeconds)]!.mouth.aa).toBeGreaterThan(0.3);
	});

	it('has the lips of a closing goal closed by the end of the sound however short it is, in the frame that reaches it', () => {
		const left = (frame: number, last: number) => (last - frame) * frameSeconds;
		const closing = (last: number) => (frame: number) => (frame < 100 ? aa : { ...stillMouth, lipsClosed: true as const, closeWithinSeconds: left(frame, last) });
		const oneFrame = watch(200, () => speaking, false, () => null, closing(100));
		const threeFrames = watch(200, () => speaking, false, () => null, closing(102));
		const ordinary = watch(200, () => speaking, false, () => null, (frame) => (frame < 100 ? aa : { ...stillMouth, lipsClosed: true }));

		expect(oneFrame[99]!.mouth.aa).toBeCloseTo(1, 9);
		expect(oneFrame[100]!.mouth.aa).toBe(0);
		expect(threeFrames[102]!.mouth.aa).toBe(0);
		expect(ordinary[100]!.mouth.aa).toBeGreaterThan(0.2);
	});

	it('has the lips closed in the next frame even where it arrives after the sound ended, and gives the next goal the frame after', () => {
		const motion = motionOf();
		const frame = (goal: MouthGoal | null, step: number) => motion.advance(speaking, step, false, null, goal);
		for (let held = 0; held < 100; held++) frame(only(mouthShape.aa), frameSeconds);

		const closing = frame({ ...stillMouth, lipsClosed: true, closeWithinSeconds: 0.025 }, frameSeconds);
		const late = frame({ ...only(mouthShape.ee), followsClosedLips: true }, 0.035);
		const after = frame(only(mouthShape.ee), frameSeconds);

		expect(closing.mouth.aa).toBeGreaterThan(0.1);
		expect(late.mouth).toEqual(stillMouth);
		expect(after.mouth.ee).toBeGreaterThan(0.2);
	});

	it.each([
		['the analyser\'s weights', only(mouthShape.ee), 1 - Math.exp(-easing.mouthRise * 0.035)],
		['no goal at all', null, 0]
	])('eases from the open mouth at its own rates for %s in the frame after a closing one that left time', (_name, goal, risen) => {
		const motion = motionOf();
		for (let held = 0; held < 100; held++) motion.advance(speaking, frameSeconds, false, null, only(mouthShape.aa));
		const closing = motion.advance(speaking, frameSeconds, false, null, { ...stillMouth, lipsClosed: true, closeWithinSeconds: 0.025 });
		const late = motion.advance(speaking, 0.035, false, null, goal);

		expect(late.mouth.aa).toBeCloseTo(closing.mouth.aa * Math.exp(-easing.mouthFall * 0.035), 9);
		expect(late.mouth.ee).toBeCloseTo(risen, 9);
	});

	it('opens again from closed lips at the ordinary rate, and shows closed lips at once under reduced motion and under a mood as zeros', () => {
		const closing = { ...stillMouth, lipsClosed: true } as const;
		const reopened = watch(200, () => speaking, false, () => null, (frame) => (frame < 100 ? closing : aa));
		const reduced = watch(30, () => speaking, true, () => null, (frame) => (frame < 10 ? aa : closing));
		const moody = watch(300, (frame) => (frame < 200 ? { ...speaking, mood: figureMood.happy } : speaking), false, () => null, (frame) => (frame < 100 ? aa : closing));

		expect(reopened[99 + Math.round(0.05 / frameSeconds)]!.mouth.aa).toBeCloseTo(1 - Math.exp(-easing.mouthRise * 0.05), 2);
		expect(reduced[9]!.mouth.aa).toBe(1);
		expect(reduced[10]!.mouth).toEqual(stillMouth);
		shapes.forEach((shape) => expect(moody[150]!.mouth[shape]).toBeCloseTo(0, 9));
	});

	it('eases a weight up and another down in one frame, each at its own rate', () => {
		const poses = watch(200, () => speaking, false, () => null, (frame) => (frame < 100 ? only(mouthShape.aa) : only(mouthShape.oh)));

		expect(poses[99]!.mouth.aa).toBeCloseTo(1, 9);
		expect(poses[109]!.mouth.aa).toBeCloseTo(Math.exp(-easing.mouthFall * 0.1), 9);
		expect(poses[109]!.mouth.oh).toBeCloseTo(1 - Math.exp(-easing.mouthRise * 0.1), 9);
	});

	it('keeps the mouth still while it speaks with no weights, and for weights given while it does not speak', () => {
		const withoutWeights = watch(200, () => speaking);
		const notSpeaking = watch(200, () => idle, false, () => null, () => aa);

		[...withoutWeights, ...notSpeaking].forEach((pose) => expect(pose.mouth).toEqual(stillMouth));
	});

	it('does not nod with the voice while the mouth is still', () => {
		const still = watch(500, () => speaking);
		const silentWeights = watch(500, () => speaking, false, () => null, () => stillMouth);

		expect(silentWeights).toEqual(still);
	});

	it('nods the head with the voice by the level times the peak of the nod times the sine of its rate on its pitch, the level being the weights\' sum up to 1', () => {
		const still = watch(500, () => speaking);
		const followed = watch(500, () => speaking, false, () => null, () => aa);
		const nod = nodOf(followed, still);

		nod.slice(atSecond(2)).forEach((pitch, index) => {
			const second = (atSecond(2) + index + 1) * frameSeconds;
			expect(pitch).toBeCloseTo(voiceNod.peakRadians * Math.sin(voiceNod.radiansPerSecond * second), 6);
		});
	});

	it('scales the nod by the sum of the weights, and caps the level at 1', () => {
		const still = watch(500, () => speaking);
		const half = nodOf(watch(500, () => speaking, false, () => null, () => ({ ...stillMouth, aa: 0.3, ih: 0.2 })), still);
		const beyond = nodOf(watch(500, () => speaking, false, () => null, () => ({ ...stillMouth, aa: 1, ih: 1, oh: 1 })), still);

		expect(Math.max(...half.slice(atSecond(2)))).toBeCloseTo(0.5 * voiceNod.peakRadians, 3);
		expect(Math.max(...beyond.slice(atSecond(2)))).toBeCloseTo(voiceNod.peakRadians, 3);
	});

	it('eases the level at the voice level rate toward the sum of the eased weights', () => {
		const still = watch(30, () => speaking);
		const followed = watch(30, () => speaking, false, () => null, () => aa);
		const second = 0.1;
		const level = nodOf(followed, still)[atSecond(second)]! / (voiceNod.peakRadians * Math.sin(voiceNod.radiansPerSecond * second));
		const expected = 1 - (easing.mouthRise * Math.exp(-easing.voiceLevel * second) - easing.voiceLevel * Math.exp(-easing.mouthRise * second)) / (easing.mouthRise - easing.voiceLevel);

		expect(level).toBeCloseTo(expected, 1);
	});

	it('lets the nod die away once the voice falls silent', () => {
		const still = watch(600, () => speaking);
		const nod = nodOf(watch(600, () => speaking, false, () => null, (frame) => (frame < 300 ? aa : null)), still);

		expect(Math.max(...nod.slice(250, 300).map(Math.abs))).toBeGreaterThan(0.5 * voiceNod.peakRadians);
		expect(Math.max(...nod.slice(500).map(Math.abs))).toBeLessThan(1e-6);
	});

	it('reaches the weights at once under reduced motion and leaves them at once, with no nod', () => {
		const everything: VowelWeights = { aa: 0.4, ih: 0.3, ou: 0.1, ee: 0.1, oh: 0.1 };
		const still = watch(30, () => speaking, true);
		const poses = watch(30, () => speaking, true, () => null, (frame) => (frame < 10 || frame >= 20 ? null : everything));

		expect(poses[9]!.mouth).toEqual(stillMouth);
		[10, 19].forEach((frame) => expect(poses[frame]!.mouth).toEqual(everything));
		expect(poses[20]!.mouth).toEqual(stillMouth);
		poses.forEach((pose, frame) => expect(pose.head.pitch).toBe(still[frame]!.head.pitch));
	});
});

describe('the figure motion while the agent speaks a mood', () => {
	const moods = Object.values(figureMood);
	const speakingMood = (mood: FigureMood): FigureFacts => ({ ...speaking, mood });
	/** The weight a mood reaches, read from the pose that reduced motion gives at once: the peak the easing goes toward. */
	const peakOf = (mood: FigureMood): number => watch(1, () => speakingMood(mood), true)[0]!.mood[mood];
	/** What a pose adds to the posture over the same frame of a figure speaking with no mood: the head's pitch and roll, the chest's trunk and the left shoulder's roll. */
	const leanOf = (pose: FigurePose, plain: FigurePose) => ({ pitch: pose.posture.pitch - plain.posture.pitch, roll: pose.posture.roll - plain.posture.roll, spine: pose.moodTrunk.spine, chest: pose.moodTrunk.chest, shoulder: pose.shoulders.left.roll - plain.shoulders.left.roll });
	/** What a mood at its peak leans the posture by, as reduced motion reaches it at once. */
	const fullLean = (mood: FigureMood) => leanOf(watch(1, () => speakingMood(mood), true)[0]!, watch(1, () => speaking, true)[0]!);
	const noMood: Record<FigureMood, number> = { happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0 };
	const aa: VowelWeights = { aa: 1, ih: 0, ou: 0, ee: 0, oh: 0 };
	const mixedMouth: VowelWeights = { aa: 0.9, ih: 0.3, ou: 0.5, ee: 0.2, oh: 0.7 };
	const stillMouthWeights: VowelWeights = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };

	it.each(moods)('eases the weight of %s up to its peak at the mood rise rate: a share of 1 - e^(-rate t) of the peak after t seconds', (mood) => {
		const poses = watch(100, () => speakingMood(mood));
		const peak = peakOf(mood);

		expect(peak).toBeGreaterThan(0.5);
		expect(peak).toBeLessThanOrEqual(1);
		[0.01, 0.05, 0.2].forEach((seconds) => {
			expect(poses[atSecond(seconds)]!.mood[mood]).toBeCloseTo(peak * (1 - Math.exp(-easing.moodRise * seconds)), 9);
		});
		moods.filter((other) => other !== mood).forEach((other) => expect(poses[99]!.mood[other]).toBe(0));
	});

	it.each(moods)('eases the weight of %s down at the mood fall rate once the agent stops: a share of e^(-rate t) is left after t seconds', (mood) => {
		const poses = watch(600, (frame) => (frame < 300 ? speakingMood(mood) : { ...idle, mood }));
		const peak = poses[299]!.mood[mood];

		expect(peak).toBeCloseTo(peakOf(mood), 9);
		[0.1, 0.5, 1].forEach((seconds) => {
			expect(poses[299 + Math.round(seconds / frameSeconds)]!.mood[mood]).toBeCloseTo(peak * Math.exp(-easing.moodFall * seconds), 9);
		});
	});

	it('shows no mood while the agent does not speak, though a mood is given, and none for a sentence without one', () => {
		[watch(300, () => ({ ...idle, mood: 'happy' })), watch(300, () => speaking)].forEach((poses) => poses.forEach((pose) => expect(pose.mood).toEqual(noMood)));
	});

	it('shows a mood while it thinks, since speaking wins', () => {
		expect(watch(300, () => ({ ...thinkingAndSpeaking, mood: 'sad' }))[299]!.mood.sad).toBeCloseTo(peakOf('sad'), 9);
	});

	it('cross-fades to another mood: the first falls at the mood fall rate while the second rises at the mood rise rate', () => {
		const poses = watch(400, (frame) => speakingMood(frame < 200 ? 'happy' : 'angry'));
		const settled = poses[199]!.mood.happy;

		[0.05, 0.2].forEach((seconds) => {
			const pose = poses[199 + Math.round(seconds / frameSeconds)]!;
			expect(pose.mood.happy).toBeCloseTo(settled * Math.exp(-easing.moodFall * seconds), 9);
			expect(pose.mood.angry).toBeCloseTo(peakOf('angry') * (1 - Math.exp(-easing.moodRise * seconds)), 3);
		});
	});

	it('fades a mood the next sentence leaves out', () => {
		const poses = watch(400, (frame) => (frame < 200 ? speakingMood('happy') : speaking));

		expect(poses[399]!.mood.happy).toBeCloseTo(poses[199]!.mood.happy * Math.exp(-easing.moodFall * 2), 9);
	});

	it('multiplies every mouth weight by the mood factor while a mood is above its threshold and by 1 while none is', () => {
		const withMood = watch(500, (frame) => (frame < 100 ? speakingMood('happy') : speaking), false, () => null, () => mixedMouth);
		const plain = watch(500, () => speaking, false, () => null, () => mixedMouth);
		const shown = withMood.map((pose) => Math.max(...Object.values(pose.mood)) > mouthUnderMood.shownAbove);

		expect(shown).toContain(true);
		expect(shown).toContain(false);
		Object.values(mouthShape).forEach((shape) => {
			expect(plain[99]!.mouth[shape]).toBeGreaterThan(0.1);
			withMood.forEach((pose, frame) => expect(pose.mouth[shape]).toBeCloseTo(plain[frame]!.mouth[shape] * (shown[frame] ? mouthUnderMood.factor : 1), 12));
		});
	});

	it('keeps the mouth still when a mood has no voice', () => {
		const poses = watch(200, () => speakingMood('happy'));

		poses.forEach((pose) => expect(pose.mouth).toEqual(stillMouthWeights));
		expect(poses[199]!.mood.happy).toBeGreaterThan(0.8);
	});

	it('leaves the voice\'s nod as the eased weights give it, whatever the mood', () => {
		const plain = watch(300, () => speaking, false, () => null, () => aa);
		const withMood = watch(300, () => speakingMood('sad'), false, () => null, () => aa);

		withMood.forEach((pose, frame) => expect(pose.head.pitch).toBe(plain[frame]!.head.pitch));
	});

	it.each(moods)('leans the posture at once under reduced motion by the whole lean of %s: the trunk forward with the chest taking the larger part, the shoulders mirrored, no turn', (mood) => {
		const [[pose], [plain]] = [watch(1, () => speakingMood(mood), true), watch(1, () => speaking, true)];
		const lean = leanOf(pose!, plain!);

		expect(pose!.mood[mood]).toBe(peakOf(mood));
		expect(pose!.posture.yaw).toBeCloseTo(plain!.posture.yaw, 12);
		expect(pose!.shoulders.right.roll - plain!.shoulders.right.roll).toBeCloseTo(-lean.shoulder, 12);
		expect(lean.spine * lean.chest).toBeGreaterThanOrEqual(0);
		expect(Math.abs(lean.chest)).toBeGreaterThanOrEqual(Math.abs(lean.spine));
	});

	it('leans the posture differently for each mood', () => {
		const leans = moods.map((mood) => Object.values(fullLean(mood)));

		leans.forEach((lean, index) => leans.slice(index + 1).forEach((other) => expect(Math.max(...lean.map((part, at) => Math.abs(part - other[at]!)))).toBeGreaterThan(0.01)));
	});

	it.each(moods)('leans the posture by the share of the weight of %s over its peak while it rises', (mood) => {
		const pose = watch(10, () => speakingMood(mood))[9]!;
		const share = pose.mood[mood] / peakOf(mood);
		const [full, lean] = [fullLean(mood), leanOf(pose, watch(10, () => speaking)[9]!)];

		expect(share).toBeCloseTo(1 - Math.exp(-easing.moodRise * 0.1), 9);
		(Object.keys(full) as (keyof typeof full)[]).forEach((part) => expect(lean[part]).toBeCloseTo(full[part] * share, 9));
	});

	it('adds the lean of two moods by their shares while one replaces the other', () => {
		const [plain, pose] = [watch(210, () => speaking)[209]!, watch(210, (frame) => speakingMood(frame < 200 ? 'happy' : 'angry'))[209]!];
		const [happyShare, angryShare] = [pose.mood.happy / peakOf('happy'), pose.mood.angry / peakOf('angry')];
		const [happy, angry] = [fullLean('happy'), fullLean('angry')];
		const lean = leanOf(pose, plain);

		expect(Math.min(happyShare, angryShare)).toBeGreaterThan(0.1);
		(Object.keys(lean) as (keyof typeof lean)[]).forEach((part) => expect(lean[part]).toBeCloseTo(happy[part] * happyShare + angry[part] * angryShare, 9));
	});

	it('leaves the posture and the shoulders as they are with no mood', () => {
		const idling = watch(300, () => idle);

		watch(300, () => speaking).forEach((pose, frame) => {
			expect(pose.posture).toEqual(idling[frame]!.posture);
			expect(pose.arms).toEqual(idling[frame]!.arms);
			expect(pose.shoulders).toEqual(idling[frame]!.shoulders);
			expect(pose.moodTrunk).toEqual({ spine: 0, chest: 0 });
		});
	});

	it('reaches a mood at once under reduced motion, holds it, swaps it at once and leaves at once', () => {
		const poses = watch(40, (frame) => (frame < 10 ? speaking : frame < 20 ? speakingMood('happy') : frame < 30 ? speakingMood('angry') : { ...idle, mood: 'angry' }), true);

		expect(poses[9]!.mood).toEqual(noMood);
		[10, 19].forEach((frame) => expect(poses[frame]!.mood).toEqual({ ...noMood, happy: peakOf('happy') }));
		[20, 29].forEach((frame) => expect(poses[frame]!.mood).toEqual({ ...noMood, angry: peakOf('angry') }));
		expect(poses[30]!.mood).toEqual(noMood);
	});

	it('multiplies the mouth by the mood factor from the first frame of a mood under reduced motion and by 1 once it is gone', () => {
		const poses = watch(30, (frame) => (frame < 10 || frame >= 20 ? speaking : speakingMood('happy')), true, () => null, () => mixedMouth);

		Object.values(mouthShape).forEach((shape) => {
			expect(poses[9]!.mouth[shape]).toBe(mixedMouth[shape]);
			expect(poses[10]!.mouth[shape]).toBeCloseTo(mixedMouth[shape] * mouthUnderMood.factor, 12);
			expect(poses[20]!.mouth[shape]).toBe(mixedMouth[shape]);
		});
	});

	it.each([['a name that is no mood', 'furious'], ['a name from the prototype chain', 'toString'], ['a number', 7], ['an object', { happy: true }], ['null', null]])(
		'shows no mood and leaves the mouth whole for %s',
		(_, unknown) => {
			const facts = { ...speaking, mood: unknown } as unknown as FigureFacts;
			const unknownMood = watch(300, () => facts, false, () => null, () => aa);
			const plain = watch(300, () => speaking, false, () => null, () => aa);

			unknownMood.forEach((pose, frame) => {
				expect(pose.mood).toEqual(noMood);
				expect(pose.mouth).toEqual(plain[frame]!.mouth);
			});
		}
	);
});

describe('the spread of a posture turn', () => {
	const posture = thinkingPosture;

	it.each([
		['neck and chest', { neck: true, chest: true }],
		['a neck alone', { neck: true, chest: false }],
		['a chest alone', { neck: false, chest: true }],
		['neither', { neck: false, chest: false }]
	])('adds up to the posture on a model with %s, so the head turns as far as the posture says', (_, bones) => {
		const { head, neck, chest } = spreadPosture(posture, bones);

		expect(head.yaw + neck.yaw + chest.yaw).toBeCloseTo(posture.yaw, 12);
		expect(head.pitch + neck.pitch + chest.pitch).toBeCloseTo(posture.pitch, 12);
		expect(head.roll + neck.roll + chest.roll).toBeCloseTo(posture.roll, 12);
	});

	it('gives the head the whole posture where the model has neither neck nor chest', () => {
		expect(spreadPosture(posture, { neck: false, chest: false }).head).toEqual(posture);
	});

	it('gives the neck and the chest each their share of the yaw', () => {
		const { neck, chest } = spreadPosture(posture, { neck: true, chest: true });

		expect(neck.yaw).toBeCloseTo(turnShare.neck * posture.yaw, 12);
		expect(chest.yaw).toBeCloseTo(turnShare.chestYaw * posture.yaw, 12);
	});

	it('leaves every bone at rest when the posture is', () => {
		const rest = { yaw: 0, pitch: 0, roll: 0 };

		expect(spreadPosture(rest, { neck: true, chest: true })).toEqual({ head: rest, neck: rest, chest: rest });
	});
});

/** The idle pose for the seed above, 10 ms frames, no thinking and no reduced motion, as the motion printed it at these frames with every draw taken from the seeded source in order; the look-at is left out, as the eyes lead the head and jump on top of it. */
const releasedIdle = [
	{ frame: 540, pose: { blink: 0, breath: 0.020895656768874456, head: { yaw: -0.04161635932390453, pitch: 0.015656019783450336, roll: 0.0199915048587643 } } },
	{ frame: 585, pose: { blink: 0.961825643172819, breath: 0.021040238825292983, head: { yaw: 0.005673312285950308, pitch: 0.0037694117636025565, roll: 0.019745667769759525 } } },
	{ frame: 960, pose: { blink: 0, breath: 0.014277515334769496, head: { yaw: -0.015340766900433452, pitch: -0.018115034548822496, roll: 0.006360561898760413 } } },
	{ frame: 1155, pose: { blink: 0.9957341762950346, breath: -0.0049763373768014095, head: { yaw: -0.0025962965084032515, pitch: -0.029215927177524845, roll: -0.004790005830756964 } } },
	{ frame: 1650, pose: { blink: 0, breath: -0.014277515334768658, head: { yaw: -0.004706420008340174, pitch: 0.011583931404945107, roll: -0.019886568123676833 } } }
];
