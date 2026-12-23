import { describe, expect, it } from 'vitest';
import { restingArm, type FigurePose } from './figureMotion.js';
import { atSecond, frameSeconds, handFrames, idle, seededRandom, speaking, thinking, thinkingAndSpeaking, watch } from '../tests/figureMotionWatch.js';

describe('the arms at rest', () => {
	it.each([
		['idle', idle],
		['speaking', speaking]
	])('lowers both upper arms about their forward axis, by the resting roll, the left one negative, when %s', (_, facts) => {
		const poses = watch(600, () => facts);

		poses.forEach(({ arms }) => {
			expect(arms.leftUpperArm.roll).toBeCloseTo(-restingArm.upperArmRoll, 12);
			expect(arms.rightUpperArm.roll).toBeCloseTo(restingArm.upperArmRoll, 12);
			expect(arms.leftUpperArm.yaw).toBe(0);
			expect(arms.rightUpperArm.yaw).toBe(0);
		});
	});

	it('turns the shoulders with the breath, the left up and the right down, by the shoulder rise at the top of a breath', () => {
		const poses = watch(1000, () => idle);
		const rises = poses.map(({ shoulders }) => shoulders.left.roll);

		expect(Math.max(...rises)).toBeCloseTo(restingArm.shoulderRise, 4);
		expect(Math.min(...rises)).toBeCloseTo(-restingArm.shoulderRise, 4);
		poses.forEach(({ shoulders }) => expect(shoulders.right.roll).toBeCloseTo(-shoulders.left.roll, 12));
	});

	it('swings the left upper arm about its x axis with the breath, by the arm swing at the top of a breath, and leaves the right one still', () => {
		const poses = watch(1000, () => idle);
		const swings = poses.map(({ arms }) => arms.leftUpperArm.pitch);

		expect(Math.max(...swings)).toBeCloseTo(restingArm.upperArmSwing, 4);
		expect(Math.min(...swings)).toBeCloseTo(-restingArm.upperArmSwing, 4);
		poses.forEach(({ arms }) => expect(arms.rightUpperArm.pitch).toBe(0));
	});

	it('holds the arms down under reduced motion, with the shoulders and the swing still, from the first frame', () => {
		const poses = watch(600, (frame) => (frame < 300 ? idle : speaking), true);

		poses.forEach(({ arms, shoulders }) => {
			expect(arms.leftUpperArm.roll).toBeCloseTo(-restingArm.upperArmRoll, 12);
			expect(arms.rightUpperArm.roll).toBeCloseTo(restingArm.upperArmRoll, 12);
			expect(shoulders.left.roll).toBeCloseTo(0, 12);
			expect(shoulders.right.roll).toBeCloseTo(0, 12);
			expect(arms.leftUpperArm.pitch).toBeCloseTo(0, 12);
		});
	});
});

describe('the right hand at the chin while the figure thinks', () => {
	const settledSeconds = 4;
	const restingArms = () => watch(1, () => idle, true)[0]!.arms;
	const settledThinkingArms = () => watch(atSecond(settledSeconds) + 1, () => thinking)[atSecond(settledSeconds)]!.arms;

	it('raises the right arm away from its rest once the thinking look has settled', () => {
		const [resting, settled] = [restingArms(), settledThinkingArms()];

		expect(settled.rightUpperArm).not.toEqual(resting.rightUpperArm);
		expect(settled.rightLowerArm).not.toEqual(resting.rightLowerArm);
	});

	it('moves the right arm monotonically from its rest to the settled pose as the thinking weight rises, the forearm folding ahead of the upper arm', () => {
		const poses = watch(atSecond(settledSeconds) + 1, () => thinking);
		const [resting, settled] = [restingArms(), settledThinkingArms()];
		const shareOf = (value: number, from: number, to: number) => (value - from) / (to - from);
		const lowerShares = poses.map(({ arms }) => shareOf(arms.rightLowerArm.yaw, resting.rightLowerArm.yaw, settled.rightLowerArm.yaw));
		const upperShares = poses.map(({ arms }) => shareOf(arms.rightUpperArm.pitch, resting.rightUpperArm.pitch, settled.rightUpperArm.pitch));

		expect(new Set(lowerShares.slice(0, handFrames))).toEqual(new Set([0]));
		lowerShares.forEach((share, frame) => {
			expect(share).toBeGreaterThanOrEqual(upperShares[frame]!);
			if (frame > 0) expect(share).toBeGreaterThanOrEqual(lowerShares[frame - 1]!);
			if (frame > 0) expect(upperShares[frame]!).toBeGreaterThanOrEqual(upperShares[frame - 1]!);
		});
		expect(lowerShares[handFrames]).toBeGreaterThan(upperShares[handFrames]!);
	});

	it.each([
		['with motion', false, atSecond(2 * settledSeconds)],
		['at the next frame under reduced motion', true, atSecond(settledSeconds)]
	])('returns the arms to rest once the figure stops thinking, %s', (_, reducedMotion, returnedFrame) => {
		const poses = watch(returnedFrame + 1, (frame) => (frame < atSecond(settledSeconds) ? thinking : idle), reducedMotion);
		const resting = restingArms();
		const returned = poses[returnedFrame]!.arms;

		expect(returned.rightUpperArm.roll).toBeCloseTo(resting.rightUpperArm.roll, 3);
		expect(returned.rightUpperArm.pitch).toBeCloseTo(resting.rightUpperArm.pitch, 3);
		expect(returned.rightLowerArm.yaw).toBeCloseTo(resting.rightLowerArm.yaw, 3);
	});

	it('shows the settled pose at the first frame under reduced motion', () => {
		const [first] = watch(1, () => thinking, true);
		const settled = settledThinkingArms();

		(['pitch', 'yaw', 'roll'] as const).forEach((angle) => {
			expect(first!.arms.rightUpperArm[angle]).toBeCloseTo(settled.rightUpperArm[angle], 3);
			expect(first!.arms.rightLowerArm[angle]).toBeCloseTo(settled.rightLowerArm[angle], 3);
		});
	});

	it('keeps the left arm as it is at rest', () => {
		const resting = watch(600, () => idle);

		watch(600, () => thinking).forEach((pose, frame) => expect(pose.arms.leftUpperArm).toEqual(resting[frame]!.arms.leftUpperArm));
	});

	it('lowers the hand when the agent speaks while the figure thinks, as speaking comes first', () => {
		const frames = atSecond(2 * settledSeconds) + 1;
		const poses = watch(frames, (frame) => (frame < atSecond(settledSeconds) ? thinking : thinkingAndSpeaking));
		const resting = restingArms();
		const lowered = poses[frames - 1]!.arms;

		expect(lowered.rightUpperArm.roll).toBeCloseTo(resting.rightUpperArm.roll, 3);
		expect(lowered.rightLowerArm.yaw).toBeCloseTo(resting.rightLowerArm.yaw, 3);
	});
});

describe('the way of the hand to the chin and back', () => {
	const settled = atSecond(5);
	const chinArms = watch(settled + 1, () => thinking)[settled]!.arms;
	const restArms = watch(1, () => idle, true)[0]!.arms;
	/** How far each arm bone is on its way from rest to the chin, frame by frame: the forearm carries the hand, the upper arm arrives last. */
	const forearmOf = (poses: FigurePose[]) => poses.map(({ arms }) => (arms.rightLowerArm.yaw - restArms.rightLowerArm.yaw) / (chinArms.rightLowerArm.yaw - restArms.rightLowerArm.yaw));
	const upperArmOf = (poses: FigurePose[]) => poses.map(({ arms }) => (arms.rightUpperArm.pitch - restArms.rightUpperArm.pitch) / (chinArms.rightUpperArm.pitch - restArms.rightUpperArm.pitch));
	const stepsOf = (shares: number[]) => shares.slice(1).map((share, index) => share - shares[index]!);
	const rising = watch(settled + 1, () => thinking);
	const falling = watch(2 * settled, (frame) => (frame < settled ? thinking : idle));
	/** The frames of a way from the first one that moves. */
	const fromItsStart = (shares: number[]) => shares.slice(stepsOf(shares).findIndex((step) => Math.abs(step) > 1e-9));
	const ways = [
		['up', fromItsStart(forearmOf(rising)), fromItsStart(upperArmOf(rising))],
		['down', fromItsStart(forearmOf(falling).slice(settled).map((share) => 1 - share)), fromItsStart(upperArmOf(falling).slice(settled).map((share) => 1 - share))]
	] as const;

	it.each(ways)('starts slowly, speeds up and settles on the way %s', (_, forearm) => {
		const steps = stepsOf(forearm);
		const fastest = Math.max(...steps);

		expect(forearm[5]).toBeLessThan(0.1);
		expect(steps.indexOf(fastest)).toBeGreaterThanOrEqual(10);
		expect(fastest).toBeGreaterThan(3 * steps[0]!);
		expect(steps[atSecond(1.2)]!).toBeLessThan(fastest / 10);
	});

	it.each(ways)('takes 0.5 to 0.9 seconds for the way %s', (_, forearm, upperArm) => {
		const seconds = (shares: number[]) => shares.findIndex((share) => share >= 0.9) * frameSeconds;

		expect(Math.max(seconds(forearm), seconds(upperArm))).toBeGreaterThanOrEqual(0.5);
		expect(Math.max(seconds(forearm), seconds(upperArm))).toBeLessThanOrEqual(0.9);
	});

	it.each([
		['ends', (turn: number) => (frame: number) => (frame < turn ? thinking : idle)],
		['begins again', (turn: number) => (frame: number) => (frame < turn - 60 || frame >= turn ? thinking : idle)]
	])('goes on from where the hand is, with no jump and no kick in speed, when a thought %s while it is on its way', (_, factsWith) => {
		const unbroken = forearmOf(rising);
		const turn = unbroken.findIndex((share) => share > 0.5) + 20;
		const poses = watch(turn + 400, factsWith(turn));

		[forearmOf, upperArmOf].forEach((sharesOf) => {
			const fastest = Math.max(...[rising, falling].flatMap((run) => stepsOf(sharesOf(run)).map(Math.abs)));
			const steps = stepsOf(sharesOf(poses));

			expect(Math.max(...steps.map(Math.abs))).toBeLessThanOrEqual(fastest + 1e-9);
			expect(Math.max(...stepsOf(steps).map(Math.abs))).toBeLessThan(fastest / 4);
		});
	});

	const seeds = Array.from({ length: 200 }, (_, index) => index + 1);

	it('rises at moments more than a second apart over many figures, never before a thought has lasted a second', () => {
		const moments = seeds.flatMap((figure) => {
			const frame = watch(400, () => thinking, false, () => null, () => null, seededRandom(figure)).findIndex(({ arms }) => arms.rightUpperArm.pitch !== 0);
			return frame < 0 ? [] : [frame * frameSeconds];
		});

		expect(moments.length).toBeGreaterThan(20);
		expect(Math.min(...moments)).toBeGreaterThanOrEqual(1 - frameSeconds);
		expect(Math.max(...moments) - Math.min(...moments)).toBeGreaterThan(1);
	});
});
