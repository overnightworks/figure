import { describe, expect, it } from 'vitest';
import { afterPause, frameWindowLength, isSlow, judgeFrames, noFrames, provingMilliseconds, recordFrameInterval, slowMedianMilliseconds, type FrameRecord, type FrameVerdict } from './frameTimeGuard.js';

/** The intervals of `count` frames, each `milliseconds` long. */
function framesOf(milliseconds: number, count: number): number[] {
	return Array.from({ length: count }, () => milliseconds);
}

/** What the guard holds after each of `intervals` is recorded in turn, going on from `record`. */
function recordAll(intervals: readonly number[], record: FrameRecord = noFrames): FrameRecord {
	return intervals.reduce(recordFrameInterval, record);
}

const half = frameWindowLength / 2;
const above = slowMedianMilliseconds + 5;
const below = slowMedianMilliseconds - 5;
/** The frames before the window is full, which the guard does not judge. */
const unjudged = frameWindowLength - 1;
const good = 50;
/** The good frames, judged ones, whose time together is the time a figure is proven in. */
const provingFrames = provingMilliseconds / good;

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
		expect(isSlow(recordAll([...framesOf(above, frameWindowLength), ...framesOf(below, frameWindowLength)]).window)).toBe(false);
	});

	it('keeps the newest window of intervals and drops the oldest', () => {
		const { window } = recordAll([...framesOf(below, frameWindowLength + 1), above]);

		expect(window).toHaveLength(frameWindowLength);
		expect(window.at(-1)).toBe(above);
	});

	/** The frames that bring the judged time to 3 900 ms, from which the slow frames that fill a slow window reach the proving time on the last of them. */
	const nearProven = framesOf(good, unjudged + 78);

	it.each<[string, readonly number[], FrameVerdict]>([
		['good frames one judged interval short of the proving time, the first 39 adding nothing', framesOf(good, unjudged + provingFrames - 1), 'undecided'],
		['good frames one millisecond short of the proving time', [...framesOf(good, unjudged + provingFrames - 1), good - 1], 'undecided'],
		['good frames that reach the proving time exactly', framesOf(good, unjudged + provingFrames), 'proven'],
		['one very long interval among quick ones, which counts no longer than the slow median', [...framesOf(10, frameWindowLength), provingMilliseconds], 'undecided'],
		['frames slow after some good seconds, before the proving time', [...framesOf(good, unjudged + 60), ...framesOf(above, half)], 'slow'],
		['slow frames one short of a slow window, just short of the proving time', [...nearProven, ...framesOf(above, half - 1)], 'undecided'],
		['the frame that would complete the proving time and also fills a slow window', [...nearProven, ...framesOf(above, half)], 'slow']
	])('judges %s', (_description, intervals, verdict) => {
		expect(judgeFrames(recordAll(intervals))).toBe(verdict);
	});

	it.each<[string, number, FrameVerdict]>([
		['the judged time reaches the proving time', unjudged + provingFrames - 60, 'proven'],
		['the judged time stays short of it', unjudged + provingFrames - 61, 'undecided']
	])('starts the window anew after a pause and keeps the seconds judged before it: %s', (_description, framesAfter, verdict) => {
		const beforePause = recordAll(framesOf(good, unjudged + 60));

		expect(judgeFrames(recordAll(framesOf(good, framesAfter), afterPause(beforePause)))).toBe(verdict);
	});
});
