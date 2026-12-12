import { figureMood, mouthShape, type FigureMood } from './expressions.js';
import { armShare, gestureLengthSeconds, type ClipTiming, type Turn } from './gestureClips.js';
import type { FigureGesture } from './gestures.js';
import { breathLean, between, createIdleMotion, longestStepSeconds } from './idleMotion.js';
import type { MouthGoal } from './soundMouth.js';
import { silence, type VowelWeights } from './vowelWeights.js';

export type { Turn } from './gestureClips.js';

/**
 * The figure's motion as a function of the facts the host reports, the time and a source of chance, with no three and no DOM: it
 * owns the order of the states and the blending between them. The states, strongest first, are speaking, thinking, listening and idle;
 * the one that is true and strongest decides the gaze, and while the agent speaks the gaze is the idle glance. Whether someone speaks
 * to the agent, and where, is read by the caller each frame and given as numbers, and so are the mouth weights of the agent's voice.
 *
 * The gaze has one goal and two eases: the look-at reaches the goal in a jump and the head follows at a slower ease, so the
 * eyes lead the head and both settle on the goal. A goal that shifts by more than `largeGazeShiftDegrees` brings the next
 * blink forward. The eyes also make small jumps of their own, an offset on the look-at alone that the head never takes: all of their
 * size at rest and while listening, `speakingJumpShare` of it while the agent speaks, none while it thinks. Under reduced motion
 * the look-at reaches the goal at once, and there are no jumps and no blink brought forward.
 *
 * The thinking look is the gaze up and to the figure's side, the head's turn, the blink at 0.8 of its idle weight and on its
 * idle schedule, the idle glance suppressed, and the easing rates. The right arm rises with the thinking weight to the hand at
 * the chin, the forearm folding ahead of the upper arm. The listening look is the gaze toward the speaker, the head's larger
 * share of its yaw, the slower yaw and the lean, and a nod every 2.5 to 5 seconds, which `spreadPosture` shares between neck
 * and head. Under reduced motion the pose is reached and left at once, and no nod comes. The speaking look is the five mouth
 * weights easing at `easing.mouthRise` up and `easing.mouthFall` down, and the head nodding with the voice by the weights' eased level. A mood the sentence
 * names shows while the agent speaks: its weight eases toward its peak at `easing.moodRise` and away at `easing.moodFall`, the mouth's weights shrink to 0.72 of
 * themselves while any mood is shown, and each mood leans the head, the trunk and the shoulders by its own share of fixed offsets. A
 * gesture the host asks for starts at the next frame and runs its clip's length on the clock the motion owns, the step of every other
 * blend; the pose names it and its seconds, and the clip over the base pose is the frame's, and while one plays the base pose's arm
 * leaves the chin by the share its clip shows, so the hand travels below the frame instead of across the face. Under reduced motion none
 * starts and a running one ends at the next frame, and the arm's share that it had taken returns to the chin at the thinking look's rate.
 */

/** What the host reports about its agent. */
export interface FigureFacts {
	readonly thinking: boolean;
	readonly speaking: boolean;
	/** The mood of the sentence the agent speaks: it shows only while the agent speaks, and a value that is no key of `figureMood` shows nothing. */
	readonly mood?: FigureMood;
}

/** The weight of each of the five mood expressions, 0 to the mood's peak. */
export type MoodWeights = Readonly<Record<FigureMood, number>>;

/** Where a speaker's centre lies from the canvas's centre, as a share of half the viewport's width to the right and of half its height downward. */
export interface SpeakerOffset {
	readonly across: number;
	readonly down: number;
}

/** What the figure's parts are set to for one frame. */
export interface FigurePose {
	/** The blink expression's weight, 0 to 1. */
	readonly blink: number;
	/** The spine's forward lean in radians. */
	readonly breath: number;
	/** The head's own turn in radians: the idle sway and the share of the gaze, set on the head bone alone. */
	readonly head: Turn;
	/** The turn a state adds to the head's, in radians, which `spreadPosture` spreads over the bones the model has; at rest it is zero. */
	readonly posture: Turn;
	/** The forward pitch in radians the listening lean adds to the spine and to the chest; the head's share is in `head`. */
	readonly trunkLean: number;
	/** The weights of the five mood expressions: each eased toward its peak while the sentence has that mood and the agent speaks, toward zero otherwise. */
	readonly mood: MoodWeights;
	/** The forward pitch in radians the moods add to the spine and to the chest, by their shares. */
	readonly moodTrunk: { readonly spine: number; readonly chest: number };
	/** The weights of the five mouth shapes, each 0 to 1: the eased share of what the voice asks for. */
	readonly mouth: VowelWeights;
	/** The look-at's angles in degrees. */
	readonly look: { readonly yaw: number; readonly pitch: number };
	/** The base pose of the arms, absolute: both lowered at rest, and while the figure thinks the right hand at the chin, by the thinking look's weight less the share of the gesture that plays. */
	readonly arms: Arms;
	/** What the shoulders add to their rest, a delta: they rise and fall with the breath and take the moods' lean. */
	readonly shoulders: Shoulders;
	/** The gesture that runs, laid over the base pose of the arm, and for how many seconds; null: none. */
	readonly gesture: GesturePlay | null;
}

/** A gesture under way: its name, the clip that started it and the seconds its clock has run, from 0 to the clip's `gestureLengthSeconds`. */
export interface GesturePlay {
	readonly name: FigureGesture;
	readonly seconds: number;
	readonly clip: ClipTiming;
}

/** The clip that plays for a gesture started now. */
export type ClipOf = (name: FigureGesture) => ClipTiming;

/** The turns of the arms' bones in radians, as the base pose sets them; the left lower arm, the hands and the fingers stay at rest. */
export interface Arms {
	readonly leftUpperArm: Turn;
	readonly rightUpperArm: Turn;
	readonly rightLowerArm: Turn;
}

/** The turns the shoulders add to their rest in radians. */
export interface Shoulders {
	readonly left: Turn;
	readonly right: Turn;
}

export interface FigureMotion {
	/** Asks for `name` to start at the next `advance`; a call while a gesture plays is ignored, with no restart and no queue. */
	gesture(name: FigureGesture): void;
	/** The pose `elapsedSeconds` after the last call, given the facts now, where the speaker is, if anyone speaks, and the mouth weights the agent's voice asks for, if any, while the page asks for reduced motion or not. */
	advance(facts: FigureFacts, elapsedSeconds: number, reducedMotion: boolean, speaker: SpeakerOffset | null, mouth: MouthGoal | null): FigurePose;
}

type Gaze = { readonly yaw: number; readonly pitch: number };

/** The gaze while thinking, in degrees: up and to the figure's side. */
export const thinkingGaze: Gaze = { yaw: -18, pitch: 13 };
/** The gaze at the edge of the half viewport, in degrees: the speaker's offset reaches it at a share of 1 and no further. */
export const speakerGazeReach: Gaze = { yaw: 40, pitch: 18 };
/** The head's extra turn at the full thinking look, in radians, and the blink's weight then, as a share of its idle weight. */
export const thinkingLook = { posture: { yaw: -0.2, pitch: -0.1, roll: 0.16 }, blinkWeight: 0.8 };
/** The lean at its full weight, in radians: the head's pitch, and the spine's and the chest's each. */
export const listeningLean = { head: 0.04, trunk: 0.02 };
/** The look-at's ease, per second: it covers nine tenths of a new goal in about 60 ms, while the head's slowest ease covers a third. */
const eyeEaseRate = 40;
/** A shift of the gaze's goal beyond this many degrees, in yaw and pitch together, brings the next blink forward; the idle glance's widest shift is below it. */
const largeGazeShiftDegrees = 18;
/** The eyes' small jumps while the agent speaks, as a share of their size at rest. */
const speakingJumpShare = 0.4;
/** The easing rates per second: the head's gaze yaw and pitch, the thinking look's weight and the lean's, the yaw while listening, the mouth's weights up and down, the mouth's weights when the lips close (at least this fast; a sound that ends before they are closed has them closed by the frame whose step covers what is left of it, or by the next frame where one skips its end) and the voice's level. */
export const easing = { yaw: 7, listeningYaw: 5, pitch: 6, thinking: 4, lean: 3, mouthRise: 38, mouthFall: 22, lipsClose: 80, voiceLevel: 12, moodRise: 9, moodFall: 4 };
/** The head's nod with the voice: its forward pitch at a full level in radians, and its angular frequency in radians a second. */
export const voiceNod = { peakRadians: 0.045, radiansPerSecond: 5.1 };
const mouthShapes = Object.values(mouthShape);
const moods = Object.values(figureMood);
/** The weight each mood eases toward while the sentence has it, and the factor the mouth's weights take while any mood's weight is above `shownAbove`. */
const moodPeak: Readonly<Record<FigureMood, number>> = { happy: 0.9, angry: 0.85, sad: 0.9, relaxed: 0.9, surprised: 0.95 };
export const mouthUnderMood = { factor: 0.72, shownAbove: 0.05 };
/** What a mood at its peak adds, in radians: to the head's pitch and roll, to the chest's pitch (0.4 on the spine, 0.6 on the chest) and, half of it and mirrored, to the shoulders' roll. */
const moodLean: Readonly<Record<FigureMood, { head: number; roll: number; chest: number; shoulder: number }>> = {
	happy: { head: -0.05, roll: 0.04, chest: -0.02, shoulder: 0.03 },
	angry: { head: 0.1, roll: 0, chest: 0.05, shoulder: 0.05 },
	sad: { head: 0.17, roll: 0.07, chest: 0.05, shoulder: -0.07 },
	relaxed: { head: 0, roll: -0.07, chest: 0, shoulder: -0.04 },
	surprised: { head: -0.1, roll: 0, chest: -0.07, shoulder: 0.07 }
};
const trunkShare = { spine: 0.4, chest: 0.6 };
const shoulderShare = 0.5;
const noMood: MoodWeights = { happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0 };
/** The head turns a share of the gaze's yaw, a larger one while listening, and tilts a share of its pitch; the look-at turns `lookGain` times the gaze. */
export const headShare = { yaw: 0.5, listeningYaw: 0.75, pitch: 0.55 };
/** The look-at turns this many times the gaze plus the eyes' jump, and no further than 90 degrees either way, so a turn never looks over the shoulder. */
export const lookGain = 2.4;
export const lookReachDegrees = 90;
/** The listening nod: a half sine of `durationSeconds` to a forward pitch of `peakRadians`, and the seconds from one nod's start to the next's, drawn from `gapSeconds`. */
export const nod = { durationSeconds: 0.9, peakRadians: 0.09, gapSeconds: [2.5, 5] as const };

const radiansPerDegree = Math.PI / 180;

/**
 * The arms at rest, each upper arm is turned down 1.38 rad about its forward axis, the left one negative
 * because its bone runs along +X; the shoulders rise by 0.012 rad at the top of a breath, the left upper arm swings 0.01 rad about x.
 */
export const restingArm = { upperArmRoll: 1.38, shoulderRise: 0.012, upperArmSwing: 0.01 };
const restTurn: Turn = { yaw: 0, pitch: 0, roll: 0 };
/** The right arm at the full thinking look, the hand at the chin: the angles of the fully raised arm; the arm blends from rest to it in these angles. */
const chinArm = { upperArm: { pitch: -0.6, yaw: 0.5, roll: 0.6 }, lowerArm: { pitch: 0, yaw: 2.4, roll: 0 } };

/** The turn `weight` of the way from `from` to `to`, each angle on its own. */
function blendedTurn(from: Turn, to: Turn, weight: number): Turn {
	return { yaw: from.yaw + (to.yaw - from.yaw) * weight, pitch: from.pitch + (to.pitch - from.pitch) * weight, roll: from.roll + (to.roll - from.roll) * weight };
}

/**
 * The share of the way to the chin that the forearm has folded when the arm is `armWeight` of the way there: it leads the upper arm, so
 * the hand rises close to the body and stays inside the frame's side, where a forearm still hanging straight would swing out beyond it.
 */
function forearmFoldShare(armWeight: number): number {
	return 1 - (1 - armWeight) ** 4;
}

/**
 * The arms' base pose: lowered, the left upper arm swinging with `breathShare`, the breath as a share of its largest lean, and the
 * right arm on its way to the chin by `thinkingWeight`, less `armGiven`, the share of the way back to rest that a gesture takes it.
 * While a gesture plays, the forearm gives way by that share of its own fold, so a wave from the chin rises as the clip lifts it; once
 * no gesture plays, `armGiven` is the arm's return, and the forearm folds ahead on it as on the way up.
 */
function baseArms(breathShare: number, thinkingWeight: number, armGiven: number, armReturning: boolean): Arms {
	const restingRightUpperArm: Turn = { yaw: 0, pitch: 0, roll: restingArm.upperArmRoll };
	const keptWeight = thinkingWeight * (1 - armGiven);
	const forearmShare = armReturning ? forearmFoldShare(keptWeight) : forearmFoldShare(thinkingWeight) * (1 - armGiven);
	return {
		leftUpperArm: { yaw: 0, pitch: restingArm.upperArmSwing * breathShare, roll: -restingArm.upperArmRoll },
		rightUpperArm: blendedTurn(restingRightUpperArm, chinArm.upperArm, keptWeight),
		rightLowerArm: blendedTurn(restTurn, chinArm.lowerArm, forearmShare)
	};
}

/** What the shoulders add to their rest for `breathShare`: the breath's lift, and `moodShoulder` radians more lift the left shoulder and lower the right one. */
function shoulderDeltas(breathShare: number, moodShoulder: number): Shoulders {
	const lift = restingArm.shoulderRise * breathShare + moodShoulder;
	return { left: { yaw: 0, pitch: 0, roll: lift }, right: { yaw: 0, pitch: 0, roll: -lift } };
}

/** The shares of a posture turn the neck takes, and the chest takes of its yaw; the head takes the rest. */
export const turnShare = { neck: 0.4, chestYaw: 0.15 };

/** Which of the bones that share a posture turn the model has. */
export interface PostureBones {
	readonly neck: boolean;
	readonly chest: boolean;
}

/** How a posture turn goes to the head, the neck and the chest; the head takes the share of a bone the model lacks, so the three add up to the posture. */
export function spreadPosture(posture: Turn, has: PostureBones): { head: Turn; neck: Turn; chest: Turn } {
	const neck = has.neck ? turnShare.neck : 0;
	const chestYaw = has.chest ? turnShare.chestYaw : 0;
	return {
		head: { yaw: posture.yaw * (1 - neck - chestYaw), pitch: posture.pitch * (1 - neck), roll: posture.roll * (1 - neck) },
		neck: { yaw: posture.yaw * neck, pitch: posture.pitch * neck, roll: posture.roll * neck },
		chest: { yaw: posture.yaw * chestYaw, pitch: 0, roll: 0 }
	};
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** The gaze toward a speaker, up being positive: the offset's share of the half viewport, clamped to 1, times the gaze's reach. */
function gazeToward(speaker: SpeakerOffset): Gaze {
	return { yaw: clamp(speaker.across, 1) * speakerGazeReach.yaw, pitch: clamp(-speaker.down, 1) * speakerGazeReach.pitch };
}

/** The gaze the state asks for: the thinking gaze while thinking, else the one toward the speaker, else the idle glance. */
function gazeFor(thinking: boolean, speaker: SpeakerOffset | null, idleGlance: Gaze): Gaze {
	if (thinking) return thinkingGaze;
	return speaker === null ? idleGlance : gazeToward(speaker);
}

/** The share of the eyes' small jump the look-at takes: none while the figure thinks, a part of it while the agent speaks. */
function jumpShare(thinking: boolean, speaking: boolean): number {
	if (thinking) return 0;
	return speaking ? speakingJumpShare : 1;
}

/** The nod's forward pitch for the step just taken, in radians: zero when no nod is under way. */
interface NodMotion {
	advance(step: number, listening: boolean, reducedMotion: boolean): number;
}

/**
 * The listening nod: the first comes at the first frame the figure listens, each next one a gap from the last
 * one's start, and listening that ends cuts a nod under way. The clock runs through every step, so the gaps stay on one timeline.
 */
function createNod(random: () => number): NodMotion {
	let clock = 0;
	let nextStart = 0;
	let startedAt: number | null = null;
	const gapSeconds = () => between(random, nod.gapSeconds);
	return {
		advance(step, listening, reducedMotion) {
			clock += step;
			if (!listening || reducedMotion) {
				startedAt = null;
				return 0;
			}
			if (clock > nextStart) {
				startedAt = clock;
				nextStart = clock + gapSeconds();
			}
			if (startedAt === null) return 0;
			const age = clock - startedAt;
			return age < nod.durationSeconds ? Math.sin((age / nod.durationSeconds) * Math.PI) * nod.peakRadians : 0;
		}
	};
}

/** A value moved toward its goal by the share an ease of `rate` a second covers in `step` seconds; all of it under reduced motion. */
function easeToward(value: number, goal: number, rate: number, step: number, reducedMotion: boolean): number {
	return value + (goal - value) * (reducedMotion ? 1 : 1 - Math.exp(-rate * step));
}

/**
 * The share of the open mouth a closing frame takes away: the ordinary closing ease, or the share of what is left of the sound that the frame covers where that is more, so
 * the frame that covers the rest of the sound has the lips closed however short the sound is; a closing goal with no time left is closed at once.
 */
function closingShare(step: number, secondsLeft: number | undefined, reducedMotion: boolean): number {
	if (reducedMotion) return 1;
	const ordinary = 1 - Math.exp(-easing.lipsClose * step);
	if (secondsLeft === undefined) return ordinary;
	return Math.max(ordinary, secondsLeft <= step ? 1 : step / secondsLeft);
}

/** The mouth's weights, each multiplied by `factor`. */
function scaled(weights: VowelWeights, factor: number): VowelWeights {
	return { aa: weights.aa * factor, ih: weights.ih * factor, ou: weights.ou * factor, ee: weights.ee * factor, oh: weights.oh * factor };
}

/** What the voice does to the figure in one frame: the eased mouth weights and the head's pitch the voice adds. */
interface MouthMotion {
	advance(step: number, goal: MouthGoal | null, reducedMotion: boolean): { readonly weights: VowelWeights; readonly headPitch: number };
}

/**
 * The mouth's easing: each weight toward its goal at `easing.mouthRise` while it rises and `easing.mouthFall` while it falls, or, while the goal is closed lips, at `easing.lipsClose` or the pace
 * that has them closed by the sound's end; a goal marked as following closed lips, in the frame after a closing frame which left time on the sound, closes the lips at once and
 * takes that goal in the frame after, so a frame that skips the sound's end leaves them closed, while any other goal, the analyser's included, eases from the shape the mouth has; the level of the eased weights' sum at `easing.voiceLevel`, and the head's nod with the voice from the level, which reduced motion leaves out.
 */
function createMouth(): MouthMotion {
	let weights = silence;
	let level = 0;
	let clock = 0;
	let closingUnfinished = false;
	return {
		advance(step, goal, reducedMotion) {
			clock += step;
			const wanted: MouthGoal = goal ?? silence;
			const lipsClosed = wanted.lipsClosed === true;
			let closing: number | undefined;
			if (lipsClosed) closing = closingShare(step, wanted.closeWithinSeconds, reducedMotion);
			else if (closingUnfinished && wanted.followsClosedLips === true) closing = 1;
			closingUnfinished = lipsClosed && !reducedMotion && wanted.closeWithinSeconds !== undefined && wanted.closeWithinSeconds > step;
			const eased = { ...weights };
			let sum = 0;
			for (const shape of mouthShapes) {
				const target = wanted[shape];
				const rate = target > weights[shape] ? easing.mouthRise : easing.mouthFall;
				eased[shape] = closing === undefined ? easeToward(weights[shape], target, rate, step, reducedMotion) : weights[shape] * (1 - closing);
				sum += eased[shape];
			}
			weights = eased;
			level = easeToward(level, sum, easing.voiceLevel, step, reducedMotion);
			const headPitch = reducedMotion ? 0 : Math.min(1, level) * voiceNod.peakRadians * Math.sin(voiceNod.radiansPerSecond * clock);
			return { weights, headPitch };
		}
	};
}

/** The mood weights of one frame, and what they add to the posture in radians. */
interface MoodMotion {
	advance(step: number, goal: FigureMood | undefined, reducedMotion: boolean): { readonly weights: MoodWeights; readonly head: number; readonly roll: number; readonly chest: number; readonly shoulder: number };
}

/**
 * The moods' easing: each weight toward its peak at `easing.moodRise` while the sentence has that mood and toward zero at `easing.moodFall`
 * otherwise, and the posture each adds by its weight's share of its peak. A goal that is no key of `figureMood` matches none.
 */
function createMood(): MoodMotion {
	let weights = noMood;
	return {
		advance(step, goal, reducedMotion) {
			const eased = { ...weights };
			const lean = { head: 0, roll: 0, chest: 0, shoulder: 0 };
			for (const mood of moods) {
				const shown = goal === mood;
				eased[mood] = easeToward(weights[mood], shown ? moodPeak[mood] : 0, shown ? easing.moodRise : easing.moodFall, step, reducedMotion);
				const share = eased[mood] / moodPeak[mood];
				for (const part of Object.keys(lean) as (keyof typeof lean)[]) lean[part] += moodLean[mood][part] * share;
			}
			weights = eased;
			return { weights, ...lean };
		}
	};
}

/** The gesture's clock: what a call asked for, and the gesture that plays. */
interface GestureMotion {
	gesture(name: FigureGesture): void;
	advance(step: number, reducedMotion: boolean): GesturePlay | null;
}

/**
 * The gesture clock. A call is kept until the next step starts it at 0, unless a gesture plays then or the page asks for reduced motion;
 * a gesture ends when its clock reaches the length of the clip it started with, whatever replaces that clip meanwhile, and reduced motion
 * ends one at once.
 */
function createGestureMotion(clipOf: ClipOf): GestureMotion {
	let playing: GesturePlay | null = null;
	let asked: FigureGesture | null = null;
	return {
		gesture(name) {
			if (playing === null) asked = name;
		},
		advance(step, reducedMotion) {
			if (reducedMotion) {
				playing = null;
			} else if (playing !== null) {
				const seconds = playing.seconds + step;
				playing = seconds < gestureLengthSeconds(playing.clip) ? { ...playing, seconds } : null;
			} else if (asked !== null) {
				playing = { name: asked, seconds: 0, clip: clipOf(asked) };
			}
			asked = null;
			return playing;
		}
	};
}

/** The eased gaze for the head and the eyes, reporting a large shift of its goal so the idle layer can bring a blink forward. */
interface GazeMotion {
	advance(goal: Gaze, listening: boolean, step: number, reducedMotion: boolean): { readonly head: Gaze; readonly eyes: Gaze };
}

function createGazeMotion(onLargeShift: () => void): GazeMotion {
	let head: Gaze = { yaw: 0, pitch: 0 };
	let eyes: Gaze = { yaw: 0, pitch: 0 };
	let previousGoal: Gaze = head;
	return {
		advance(goal, listening, step, reducedMotion) {
			if (!reducedMotion && Math.hypot(goal.yaw - previousGoal.yaw, goal.pitch - previousGoal.pitch) > largeGazeShiftDegrees) onLargeShift();
			previousGoal = goal;
			head = {
				yaw: easeToward(head.yaw, goal.yaw, listening ? easing.listeningYaw : easing.yaw, step, reducedMotion),
				pitch: easeToward(head.pitch, goal.pitch, easing.pitch, step, reducedMotion)
			};
			eyes = { yaw: easeToward(eyes.yaw, goal.yaw, eyeEaseRate, step, reducedMotion), pitch: easeToward(eyes.pitch, goal.pitch, eyeEaseRate, step, reducedMotion) };
			return { head, eyes };
		}
	};
}

/** The motion for one figure; `clipOf` names the clip a gesture starts with. */
export function createFigureMotion(random: () => number, clipOf: ClipOf): FigureMotion {
	const idle = createIdleMotion(random);
	const nodding = createNod(random);
	const mouthMotion = createMouth();
	const moodMotion = createMood();
	const gestureMotion = createGestureMotion(clipOf);
	const gazeMotion = createGazeMotion(idle.blinkWithGazeShift);
	let thinkingWeight = 0;
	let leanWeight = 0;
	let armGiven = 0;

	return {
		gesture: gestureMotion.gesture,
		advance(facts, elapsedSeconds, reducedMotion, speaker, mouth) {
			const step = Math.min(elapsedSeconds, longestStepSeconds);
			const base = idle.advance(elapsedSeconds, reducedMotion);
			const ease = (value: number, goal: number, rate: number) => easeToward(value, goal, rate, step, reducedMotion);
			const thinking = facts.thinking && !facts.speaking;
			const heard = facts.speaking || thinking ? null : speaker;
			const listening = heard !== null;
			const nodPitch = nodding.advance(step, listening, reducedMotion);
			const voice = mouthMotion.advance(step, facts.speaking ? mouth : null, reducedMotion);
			const mood = moodMotion.advance(step, facts.speaking ? facts.mood : undefined, reducedMotion);
			const moodShown = moods.some((name) => mood.weights[name] > mouthUnderMood.shownAbove);
			const gaze = gazeMotion.advance(gazeFor(thinking, heard, base.glance), listening, step, reducedMotion);
			const jump = jumpShare(thinking, facts.speaking);
			const breathShare = base.breath / breathLean;
			thinkingWeight = ease(thinkingWeight, thinking ? 1 : 0, easing.thinking);
			leanWeight = ease(leanWeight, listening ? 1 : 0, easing.lean);
			const gesture = gestureMotion.advance(step, reducedMotion);
			// The share a gesture took from the chin returns at the thinking look's rate when none plays, also once the page lifts reduced motion mid-return, not in one frame.
			armGiven = gesture === null ? easeToward(armGiven, 0, easing.thinking, step, false) : armShare(gesture.clip, gesture.seconds);
			return {
				blink: thinking ? base.blink * thinkingLook.blinkWeight : base.blink,
				breath: base.breath,
				head: {
					yaw: gaze.head.yaw * radiansPerDegree * (listening ? headShare.listeningYaw : headShare.yaw) + base.sway.yaw,
					pitch: -gaze.head.pitch * radiansPerDegree * headShare.pitch + leanWeight * listeningLean.head + base.sway.pitch + voice.headPitch,
					roll: base.sway.roll
				},
				posture: {
					yaw: thinkingWeight * thinkingLook.posture.yaw,
					pitch: thinkingWeight * thinkingLook.posture.pitch + nodPitch + mood.head,
					roll: thinkingWeight * thinkingLook.posture.roll + mood.roll
				},
				trunkLean: leanWeight * listeningLean.trunk,
				mood: mood.weights,
				moodTrunk: { spine: mood.chest * trunkShare.spine, chest: mood.chest * trunkShare.chest },
				mouth: moodShown ? scaled(voice.weights, mouthUnderMood.factor) : voice.weights,
				look: { yaw: clamp(gaze.eyes.yaw * lookGain + jump * base.eyes.yaw, lookReachDegrees), pitch: clamp(gaze.eyes.pitch * lookGain + jump * base.eyes.pitch, lookReachDegrees) },
				arms: baseArms(breathShare, thinkingWeight, armGiven, gesture === null),
				shoulders: shoulderDeltas(breathShare, mood.shoulder * shoulderShare),
				gesture
			};
		}
	};
}
