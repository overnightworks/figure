/** The thinking poses as data, and the draw that picks one for a thought, with no three and no DOM. */
import type { Turn } from './gestureClips.js';

/** One way to think: where the gaze goes in degrees, what the head and trunk add in radians, and whether the hand comes to the chin. */
export interface ThinkingPose {
	readonly gaze: { readonly yaw: number; readonly pitch: number };
	/** The head's extra turn, which `spreadPosture` shares out. */
	readonly posture: Turn;
	/** The forward pitch of the spine and of the chest, each. */
	readonly trunkLean: number;
	readonly hand: boolean;
}

export const thinkingPoses = {
	up: { gaze: { yaw: 8, pitch: 18 }, posture: { yaw: 0.06, pitch: -0.14, roll: -0.07 }, trunkLean: -0.015, hand: false },
	aside: { gaze: { yaw: 22, pitch: 5 }, posture: { yaw: 0.2, pitch: -0.02, roll: -0.13 }, trunkLean: 0, hand: false },
	chin: { gaze: { yaw: -18, pitch: 13 }, posture: { yaw: -0.2, pitch: -0.1, roll: 0.16 }, trunkLean: 0, hand: true },
	down: { gaze: { yaw: -12, pitch: -12 }, posture: { yaw: -0.08, pitch: 0.14, roll: 0.08 }, trunkLean: 0.03, hand: false }
} as const satisfies Record<string, ThinkingPose>;

export type ThinkingPoseName = keyof typeof thinkingPoses;

/** How much a figure likes each pose, against the others. */
export type PosePreference = Readonly<Record<ThinkingPoseName, number>>;

/** The blink's weight while a pose shows, as a share of its idle weight. */
export const thinkingBlinkWeight = 0.8;
/** The seconds a thought lasts before the hand rises, so a short one never lifts an arm; wide, so the hands of several figures rise apart. */
export const handAfterSeconds = [1, 2.2] as const;

export const thinkingPoseNames = Object.keys(thinkingPoses) as ThinkingPoseName[];

/** A pose drawn by the figure's preference, never `previous`. */
export function drawThinkingPose(random: () => number, preference: PosePreference, previous: ThinkingPoseName | null): ThinkingPoseName {
	const candidates = thinkingPoseNames.filter((name) => name !== previous);
	let rest = random() * candidates.reduce((sum, name) => sum + preference[name], 0);
	return candidates.find((name, index) => index === candidates.length - 1 || (rest -= preference[name]) < 0)!;
}
