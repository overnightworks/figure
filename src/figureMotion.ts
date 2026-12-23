import { figureMood, mouthShape, type FigureMood } from './expressions.js';
import { armShare, gestureLengthSeconds, type ClipTiming, type Turn } from './gestureClips.js';
import type { FigureGesture } from './gestures.js';
import { breathLean, between, createIdleMotion, longestStepSeconds } from './idleMotion.js';
import type { MouthGoal } from './soundMouth.js';
import { drawThinkingPose, handAfterSeconds, thinkingBlinkWeight, thinkingPoseNames, thinkingPoses, type PosePreference, type ThinkingPose, type ThinkingPoseName } from './thinkingPoses.js';
import { silence, type VowelWeights } from './vowelWeights.js';

/**
 * The figure's motion as a function of the facts the host reports, the time and a source of chance, with no three and no DOM: it
 * owns the order of the states and the blending between them. The states, strongest first, are speaking, thinking, listening and idle;
 * the one that is true and strongest decides the gaze, and while the agent speaks the gaze is the idle glance. Whether someone speaks
 * to the agent, and where, is read by the caller each frame and given as numbers, and so are the mouth weights of the agent's voice.
 *
 * The gaze has one goal and two eases: the look-at reaches the goal in a jump and the head follows at a slower ease, so the
 * eyes lead the head and both settle on the goal; the head's goal is its share of it, a larger one of the yaw while listening. A goal that shifts by more than `largeGazeShiftDegrees` brings the next
 * blink forward. The eyes also make small jumps of their own, an offset on the look-at alone that the head never takes: all of their
 * size at rest and while listening, `speakingJumpShare` of it while the agent speaks, none while it thinks. Under reduced motion
 * the look-at reaches the goal at once, and there are no jumps and no blink brought forward.
 *
 * Each figure has a manner, drawn once from the states' own source of chance: how fast it reacts, how fast it eases into and out of a
 * state, how large and how frequent its nods are and which thinking poses it prefers. A thought and a turn to a new speaker begin after
 * a drawn moment, not at the reported frame, and a state that ends before that moment never shows; until then a new speaker leaves the
 * gaze on the old one. A thought and listening that end are left after a drawn moment too, shorter than the figure's reaction, and go
 * on without a break if they begin again before it. Speaking waits for nothing: a thought or listening gives way at once, by easing.
 *
 * A thought shows one pose of `thinkingPoses`, drawn anew for it and never the one shown last: the gaze, the head's and trunk's turn,
 * the blink at `thinkingBlinkWeight` of its idle weight on its idle schedule, and the idle glance suppressed. A pose with the hand
 * raises the right arm to the chin only once the thought has lasted a drawn time, the forearm folding ahead of the upper arm; the hand
 * starts slowly, speeds up and settles, on the way up and down, and keeps its speed when the way turns. The
 * listening look is the gaze toward the speaker, the head's larger share of its yaw, the slower yaw and the lean, and nods, the first
 * a drawn time after listening begins, which `spreadPosture` shares between neck and head; a nod under way when listening ends dies
 * away. Under reduced motion a state shows and leaves at once, the hand included, and no nod comes. The speaking look is the five mouth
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
	/** Who it is: the same object for the same speaker, so a moved one is followed and a new one waits for the figure's reaction. */
	readonly who: object;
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
	/** The base pose of the arms, absolute: both lowered at rest, and the right hand on its way to the chin while a thought has raised it, by the raised hand's weight less the share of the gesture that plays. */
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

/** The gaze at the edge of the half viewport, in degrees: the speaker's offset reaches it at a share of 1 and no further. */
export const speakerGazeReach: Gaze = { yaw: 40, pitch: 18 };
/** The lean at its full weight, in radians: the head's pitch, and the spine's and the chest's each. */
export const listeningLean = { head: 0.04, trunk: 0.02 };
/** The look-at's ease, per second: it covers nine tenths of a new goal in about 60 ms, while the head's slowest ease covers a third. */
const eyeEaseRate = 40;
/** A shift of the gaze's goal beyond this many degrees, in yaw and pitch together, brings the next blink forward; the idle glance's widest shift is below it. */
const largeGazeShiftDegrees = 18;
/** The eyes' small jumps while the agent speaks, as a share of their size at rest. */
const speakingJumpShare = 0.4;
/** The easing rates per second: the head's gaze yaw and pitch, the thinking pose's and the lean's, the yaw while listening, the mouth's weights up and down, the mouth's weights when the lips close (at least this fast; a sound that ends before they are closed has them closed by the frame whose step covers what is left of it, or by the next frame where one skips its end) and the voice's level. `hand` is the rate of the raised hand's way, which starts at rest. */
export const easing = { yaw: 7, listeningYaw: 5, pitch: 6, thinking: 4, hand: 5.5, lean: 3, mouthRise: 38, mouthFall: 22, lipsClose: 80, voiceLevel: 12, moodRise: 9, moodFall: 4 };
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
/** The listening nod: a half sine of `durationSeconds` to a forward pitch of `peakRadians`, the seconds from listening's beginning to the first, drawn from `firstSeconds`, and from one nod's start to the next's, drawn from `gapSeconds`; a figure's manner scales the peak and the gaps. */
export const nod = { durationSeconds: 0.9, peakRadians: 0.09, firstSeconds: [0.6, 2.4] as const, gapSeconds: [2.5, 5] as const };
/** The ranges a figure's manner is drawn from. A reaction takes the figure's own seconds and a jitter drawn for each, within 0.1 to 0.7 s together; a state that ends is left after a share of the figure's own seconds, drawn for each, so sooner than any reaction of it and within 0.4 s; the rest are factors on the easing rates of the states, the nod's peak and the gaps between nods, and each pose's preference. */
export const manner = {
	reactionSeconds: [0.15, 0.65],
	reactionJitter: [-0.05, 0.05],
	leavingShare: [0.15, 0.6],
	pace: [0.7, 1.3],
	nodSize: [0.65, 1.35],
	nodSpacing: [0.8, 1.2],
	preference: [0.25, 1.75]
} as const;
/** How far short of its moment a time counts as reached, so a sum of steps does not miss it by a rounding error. */
const reachedSlackSeconds = 1e-9;

const radiansPerDegree = Math.PI / 180;

/**
 * The arms at rest, each upper arm is turned down 1.38 rad about its forward axis, the left one negative
 * because its bone runs along +X; the shoulders rise by 0.012 rad at the top of a breath, the left upper arm swings 0.01 rad about x.
 */
export const restingArm = { upperArmRoll: 1.38, shoulderRise: 0.012, upperArmSwing: 0.01 };
const restTurn: Turn = { yaw: 0, pitch: 0, roll: 0 };
/** The right arm at the chin, the hand at the chin: the angles of the fully raised arm; the arm blends from rest to it in these angles. */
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
 * right arm on its way to the chin by `handWeight`, less `armGiven`, the share of the way back to rest that a gesture takes it.
 * While a gesture plays, the forearm gives way by that share of its own fold, so a wave from the chin rises as the clip lifts it; once
 * no gesture plays, `armGiven` is the arm's return, and the forearm folds ahead on it as on the way up.
 */
function baseArms(breathShare: number, handWeight: number, armGiven: number, armReturning: boolean): Arms {
	const restingRightUpperArm: Turn = { yaw: 0, pitch: 0, roll: restingArm.upperArmRoll };
	const keptWeight = handWeight * (1 - armGiven);
	const forearmShare = armReturning ? forearmFoldShare(keptWeight) : forearmFoldShare(handWeight) * (1 - armGiven);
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

/** The gaze the state asks for: the thinking pose's while one shows, else the one toward the speaker, else the idle glance. */
function gazeFor(pose: ThinkingPose | undefined, speaker: SpeakerOffset | null, idleGlance: Gaze): Gaze {
	if (pose !== undefined) return pose.gaze;
	return speaker === null ? idleGlance : gazeToward(speaker);
}

/** The share of the eyes' small jump the look-at takes: none while the figure thinks, a part of it while the agent speaks. */
function jumpShare(thinking: boolean, speaking: boolean): number {
	if (thinking) return 0;
	return speaking ? speakingJumpShare : 1;
}

/** What a figure does its own way, drawn once. */
interface Manner {
	readonly reactionSeconds: number;
	readonly pace: number;
	readonly nodSize: number;
	readonly nodSpacing: number;
	readonly preference: PosePreference;
}

function drawManner(random: () => number): Manner {
	return {
		reactionSeconds: between(random, manner.reactionSeconds),
		pace: between(random, manner.pace),
		nodSize: between(random, manner.nodSize),
		nodSpacing: between(random, manner.nodSpacing),
		preference: Object.fromEntries(thinkingPoseNames.map((name) => [name, between(random, manner.preference)])) as PosePreference
	};
}

const reached = (seconds: number, moment: number) => seconds >= moment - reachedSlackSeconds;

/** The moment one reaction takes: the figure's own, and a jitter. */
function drawReaction(random: () => number, { reactionSeconds }: Manner): number {
	return reactionSeconds + between(random, manner.reactionJitter);
}

/** The thought that shows: its pose, and whether the hand is up. */
interface ShownThought {
	readonly pose: ThinkingPose;
	readonly handUp: boolean;
}

/** Keeps a state that has ended for a moment of the figure's own. */
interface Leaving {
	/** Whether the state is still kept: from the first step it is `ended`, for a drawn moment, and not at all where it goes `atOnce`. */
	keeps(step: number, ended: boolean, atOnce: boolean): boolean;
}

function createLeaving(random: () => number, { reactionSeconds }: Manner): Leaving {
	let left: { seconds: number; moment: number } | null = null;
	return {
		keeps(step, ended, atOnce) {
			if (!ended || atOnce) {
				left = null;
				return false;
			}
			if (left === null) left = { seconds: 0, moment: reactionSeconds * between(random, manner.leavingShare) };
			else left.seconds += step;
			return !reached(left.seconds, left.moment);
		}
	};
}

interface ThoughtMotion {
	advance(step: number, facts: FigureFacts, reducedMotion: boolean): ShownThought | null;
}

/**
 * The thoughts: each draws its pose, its moment and the time its hand waits when it begins, and shows from its moment on. A thought
 * that has shown, or raised the hand, keeps it until it is left, a drawn moment after it ends or at once when the agent speaks; its
 * clock stands while it is being left, so no hand rises then. The pose a thought may not take is the one shown last.
 */
function createThought(random: () => number, own: Manner): ThoughtMotion {
	const leaving = createLeaving(random, own);
	let shownLast: ThinkingPoseName | null = null;
	let thought: { name: ThinkingPoseName; seconds: number; moment: number; handMoment: number; shown: boolean; handUp: boolean } | null = null;
	return {
		advance(step, facts, reducedMotion) {
			const thinking = facts.thinking && !facts.speaking;
			const kept = leaving.keeps(step, !thinking && thought?.shown === true, facts.speaking || reducedMotion);
			if (kept) return { pose: thinkingPoses[thought!.name], handUp: thought!.handUp };
			if (!thinking) {
				thought = null;
				return null;
			}
			if (thought === null) {
				const name = drawThinkingPose(random, own.preference, shownLast);
				thought = { name, seconds: 0, moment: drawReaction(random, own), handMoment: between(random, handAfterSeconds), shown: false, handUp: false };
			} else {
				thought.seconds += step;
			}
			thought.shown ||= reducedMotion || reached(thought.seconds, thought.moment);
			if (!thought.shown) return null;
			shownLast = thought.name;
			const pose = thinkingPoses[thought.name];
			thought.handUp ||= pose.hand && (reducedMotion || reached(thought.seconds, thought.handMoment));
			return { pose, handUp: thought.handUp };
		}
	};
}

/** What a thought's pose adds to the figure in one frame: the eased turn and trunk lean, and the raised hand's weight. */
interface ThoughtBlend {
	advance(step: number, thought: ShownThought | null, reducedMotion: boolean): { readonly turn: Turn; readonly lean: number; readonly handWeight: number };
}

/**
 * The raised hand's way to the chin and back, as the arm's weight, 0 to 1. The way follows its goal as a critically damped spring of
 * `rate` a second, so it starts at rest, settles, and keeps its speed when the goal changes; the arm's weight is its square, which
 * spreads the hand's travel over the way although the forearm leads. Under reduced motion the hand is at its goal at once.
 */
function createHandWay(rate: number): { advance(step: number, goal: number, reducedMotion: boolean): number } {
	let way = 0;
	let speed = 0;
	return {
		advance(step, goal, reducedMotion) {
			if (reducedMotion) {
				way = goal;
				speed = 0;
			} else {
				const offset = way - goal;
				const drive = speed + rate * offset;
				const decay = Math.exp(-rate * step);
				way = goal + (offset + drive * step) * decay;
				speed = (speed - rate * drive * step) * decay;
			}
			return way ** 2;
		}
	};
}

/** The pose's turn and lean ease in while a thought shows and out once it is gone, and the hand goes its way, all at the figure's `pace`. */
function createThoughtBlend(pace: number): ThoughtBlend {
	let turn = restTurn;
	let lean = 0;
	const hand = createHandWay(easing.hand * pace);
	return {
		advance(step, thought, reducedMotion) {
			const ease = (value: number, goal: number) => easeToward(value, goal, easing.thinking * pace, step, reducedMotion);
			const goal = thought?.pose.posture ?? restTurn;
			turn = { yaw: ease(turn.yaw, goal.yaw), pitch: ease(turn.pitch, goal.pitch), roll: ease(turn.roll, goal.roll) };
			lean = ease(lean, thought?.pose.trunkLean ?? 0);
			return { turn, lean, handWeight: hand.advance(step, thought?.handUp ? 1 : 0, reducedMotion) };
		}
	};
}

interface AttentionMotion {
	advance(step: number, speaker: SpeakerOffset | null, leaveAtOnce: boolean, reducedMotion: boolean): SpeakerOffset | null;
}

/**
 * Whom the figure turns to: a new speaker after its moment, and the old one, where it last was, until then; once nobody speaks,
 * nobody after a drawn moment, or at once where the caller says so: what hides the listening then must not give way to a gone speaker.
 */
function createAttention(random: () => number, own: Manner): AttentionMotion {
	const leaving = createLeaving(random, own);
	let attended: SpeakerOffset | null = null;
	let waiting: { who: object; seconds: number; moment: number } | null = null;
	return {
		advance(step, speaker, leaveAtOnce, reducedMotion) {
			const kept = leaving.keeps(step, speaker === null && attended !== null, leaveAtOnce || reducedMotion);
			if (speaker === null || speaker.who === attended?.who) {
				waiting = null;
				if (!kept) attended = speaker;
				return attended;
			}
			if (waiting?.who === speaker.who) waiting.seconds += step;
			else waiting = { who: speaker.who, seconds: 0, moment: drawReaction(random, own) };
			if (reducedMotion || reached(waiting.seconds, waiting.moment)) attended = speaker;
			return attended;
		}
	};
}

/** The nod's forward pitch for the step just taken, in radians: zero when no nod is under way and none is dying away. */
interface NodMotion {
	advance(step: number, listening: boolean, reducedMotion: boolean): number;
}

/**
 * The listening nod: the first a drawn time after listening begins, each next one a gap from the last one's start. A nod under way
 * when listening ends is not resumed: what it had pitched dies away at the head's pitch rate.
 */
function createNod(random: () => number, { nodSize, nodSpacing }: Manner): NodMotion {
	let clock = 0;
	let nextStart: number | null = null;
	let startedAt: number | null = null;
	let underWay = 0;
	let dying = 0;
	return {
		advance(step, listening, reducedMotion) {
			clock += step;
			dying = easeToward(dying, 0, easing.pitch, step, reducedMotion);
			if (!listening || reducedMotion) {
				if (!reducedMotion) dying += underWay;
				underWay = 0;
				nextStart = null;
				startedAt = null;
				return dying;
			}
			nextStart ??= clock + between(random, nod.firstSeconds);
			if (reached(clock, nextStart)) {
				startedAt = clock;
				nextStart = clock + between(random, nod.gapSeconds) * nodSpacing;
			}
			const age = startedAt === null ? nod.durationSeconds : clock - startedAt;
			underWay = age < nod.durationSeconds ? Math.sin((age / nod.durationSeconds) * Math.PI) * nod.peakRadians * nodSize : 0;
			return underWay + dying;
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

/** The head's turn and the eyes' gaze, both eased, in degrees, reporting a large shift of its goal so the idle layer can bring a blink forward. */
interface GazeMotion {
	advance(goal: Gaze, state: 'listening' | 'thinking' | null, step: number, reducedMotion: boolean): { readonly head: Gaze; readonly eyes: Gaze };
}

/**
 * The head eases to its share of the gaze, so a change of the share turns it no faster than a change of the gaze does: at the
 * figure's `pace` into a state and out of it, until the idle glance moves on; an idle glance eases at the plain rates.
 */
function createGazeMotion(pace: number, onLargeShift: () => void): GazeMotion {
	let head: Gaze = { yaw: 0, pitch: 0 };
	let eyes: Gaze = { yaw: 0, pitch: 0 };
	let previousGoal: Gaze = head;
	let inState = false;
	let paced = false;
	return {
		advance(goal, state, step, reducedMotion) {
			const moved = goal.yaw !== previousGoal.yaw || goal.pitch !== previousGoal.pitch;
			if (!reducedMotion && Math.hypot(goal.yaw - previousGoal.yaw, goal.pitch - previousGoal.pitch) > largeGazeShiftDegrees) onLargeShift();
			previousGoal = goal;
			paced = state !== null || (paced && (inState || !moved));
			inState = state !== null;
			const paceNow = paced ? pace : 1;
			const listening = state === 'listening';
			head = {
				yaw: easeToward(head.yaw, goal.yaw * (listening ? headShare.listeningYaw : headShare.yaw), paceNow * (listening ? easing.listeningYaw : easing.yaw), step, reducedMotion),
				pitch: easeToward(head.pitch, goal.pitch * headShare.pitch, paceNow * easing.pitch, step, reducedMotion)
			};
			eyes = { yaw: easeToward(eyes.yaw, goal.yaw, eyeEaseRate, step, reducedMotion), pitch: easeToward(eyes.pitch, goal.pitch, eyeEaseRate, step, reducedMotion) };
			return { head, eyes };
		}
	};
}

/** The motion for one figure; `idleRandom` is the idle life's source of chance, `stateRandom` that of the manner and the states, so what a state draws never moves the idle life; `clipOf` names the clip a gesture starts with. */
export function createFigureMotion(idleRandom: () => number, stateRandom: () => number, clipOf: ClipOf): FigureMotion {
	const idle = createIdleMotion(idleRandom);
	const own = drawManner(stateRandom);
	const thoughts = createThought(stateRandom, own);
	const thoughtBlend = createThoughtBlend(own.pace);
	const attention = createAttention(stateRandom, own);
	const nodding = createNod(stateRandom, own);
	const mouthMotion = createMouth();
	const moodMotion = createMood();
	const gestureMotion = createGestureMotion(clipOf);
	const gazeMotion = createGazeMotion(own.pace, idle.blinkWithGazeShift);
	let leanWeight = 0;
	let armGiven = 0;

	return {
		gesture: gestureMotion.gesture,
		advance(facts, elapsedSeconds, reducedMotion, speaker, mouth) {
			const step = Math.min(elapsedSeconds, longestStepSeconds);
			const base = idle.advance(elapsedSeconds, reducedMotion);
			const thought = thoughts.advance(step, facts, reducedMotion);
			const listeningHidden = facts.speaking || thought !== null;
			const attended = attention.advance(step, speaker, listeningHidden, reducedMotion);
			const heard = listeningHidden ? null : attended;
			const listening = heard !== null;
			const nodPitch = nodding.advance(step, listening, reducedMotion);
			const voice = mouthMotion.advance(step, facts.speaking ? mouth : null, reducedMotion);
			const mood = moodMotion.advance(step, facts.speaking ? facts.mood : undefined, reducedMotion);
			const moodShown = moods.some((name) => mood.weights[name] > mouthUnderMood.shownAbove);
			const listeningState = listening ? 'listening' : null;
			const state = thought !== null ? 'thinking' : listeningState;
			const gaze = gazeMotion.advance(gazeFor(thought?.pose, heard, base.glance), state, step, reducedMotion);
			const jump = jumpShare(thought !== null, facts.speaking);
			const breathShare = base.breath / breathLean;
			const thinking = thoughtBlend.advance(step, thought, reducedMotion);
			leanWeight = easeToward(leanWeight, listening ? 1 : 0, easing.lean * own.pace, step, reducedMotion);
			const gesture = gestureMotion.advance(step, reducedMotion);
			// The share a gesture took from the chin returns at the thinking rate when none plays, also once the page lifts reduced motion mid-return, not in one frame.
			armGiven = gesture === null ? easeToward(armGiven, 0, easing.thinking, step, false) : armShare(gesture.clip, gesture.seconds);
			return {
				blink: thought !== null ? base.blink * thinkingBlinkWeight : base.blink,
				breath: base.breath,
				head: {
					yaw: gaze.head.yaw * radiansPerDegree + base.sway.yaw,
					pitch: -gaze.head.pitch * radiansPerDegree + leanWeight * listeningLean.head + base.sway.pitch + voice.headPitch,
					roll: base.sway.roll
				},
				posture: { yaw: thinking.turn.yaw, pitch: thinking.turn.pitch + nodPitch + mood.head, roll: thinking.turn.roll + mood.roll },
				trunkLean: leanWeight * listeningLean.trunk + thinking.lean,
				mood: mood.weights,
				moodTrunk: { spine: mood.chest * trunkShare.spine, chest: mood.chest * trunkShare.chest },
				mouth: moodShown ? scaled(voice.weights, mouthUnderMood.factor) : voice.weights,
				look: { yaw: clamp(gaze.eyes.yaw * lookGain + jump * base.eyes.yaw, lookReachDegrees), pitch: clamp(gaze.eyes.pitch * lookGain + jump * base.eyes.pitch, lookReachDegrees) },
				arms: baseArms(breathShare, thinking.handWeight, armGiven, gesture === null),
				shoulders: shoulderDeltas(breathShare, mood.shoulder * shoulderShare),
				gesture
			};
		}
	};
}
