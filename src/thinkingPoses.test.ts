import { describe, expect, it } from 'vitest';
import { drawThinkingPose, thinkingPoseNames, type PosePreference } from './thinkingPoses.js';

const even: PosePreference = { up: 1, aside: 1, chin: 1, down: 1 };
/** Draws from one end of the source to the other. */
const sweep = Array.from({ length: 100 }, (_, index) => index / 100);

describe('the draw of a thinking pose', () => {
	it.each(thinkingPoseNames)('gives every pose but %s after it', (previous) => {
		const drawn = new Set(sweep.map((share) => drawThinkingPose(() => share, even, previous)));

		expect([...drawn].sort()).toEqual(thinkingPoseNames.filter((name) => name !== previous).sort());
	});

	it('draws a preferred pose more often than another', () => {
		const names = sweep.map((share) => drawThinkingPose(() => share, { ...even, down: 7 }, null));

		expect(names.filter((name) => name === 'down').length).toBeGreaterThan(60);
	});

	it('gives the last pose for a source at the top of its range', () => {
		expect(drawThinkingPose(() => 0.9999999999999999, even, null)).toBe(thinkingPoseNames.at(-1));
	});
});
