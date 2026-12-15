import { describe, expect, it } from 'vitest';
import { frameWindowLength, isSlow, recordFrameInterval, slowMedianMilliseconds } from './frameTimeGuard.js';

/** The intervals of `count` frames, each `milliseconds` long. */
function framesOf(milliseconds: number, count: number): number[] {
	return Array.from({ length: count }, () => milliseconds);
}

/** The window the guard holds after each of `intervals` is recorded in turn. */
function recordAll(intervals: readonly number[]): readonly number[] {
	return intervals.reduce<readonly number[]>((window, interval) => recordFrameInterval(window, interval), []);
}

const half = frameWindowLength / 2;
const above = slowMedianMilliseconds + 5;
const below = slowMedianMilliseconds - 5;

describe('the frame-time guard', () => {
	it.each([
		['a full window below the slow median', framesOf(below, frameWindowLength), false],
		['a full window above the slow median', framesOf(above, frameWindowLength), true],
		['a full window whose median is the slow median, not above it', framesOf(slowMedianMilliseconds, frameWindowLength), false],
		['one interval short of a window, however slow', framesOf(above * 4, frameWindowLength - 1), false],
		['a window of which one more than half is above the slow median, listed first', [...framesOf(above, half + 1), ...framesOf(below, half - 1)], true],
		['a window of which exactly half is above the slow median: the median is the upper middle value', [...framesOf(below, half), ...framesOf(above, half)], true],
		['a window of which one less than half is above the slow median', [...framesOf(above, half - 1), ...framesOf(below, half + 1)], false],
	])('judges %s', (_description, intervals, slow) => {
		expect(isSlow(intervals)).toBe(slow);
	});

	it('gives no slow once the slow intervals have left the window', () => {
		expect(isSlow(recordAll([...framesOf(above, frameWindowLength), ...framesOf(below, frameWindowLength)]))).toBe(false);
	});

	it('keeps the newest window of intervals and drops the oldest', () => {
		const window = recordAll([...framesOf(below, frameWindowLength + 1), above]);

		expect(window).toHaveLength(frameWindowLength);
		expect(window.at(-1)).toBe(above);
	});
});
