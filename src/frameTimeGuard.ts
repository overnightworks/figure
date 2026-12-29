/**
 * The frame-time guard: whether a device can draw a figure. A figure is slow when the median of its last 40 frame intervals is above
 * 55 ms, and proven once the guard has judged 5 s of its frames without finding it slow. The judged time is the sum of the intervals
 * of the frames at which a full window was there, none counting longer than the slow median. Pure: it reads numbers and names no
 * clock, canvas or renderer.
 */
export const frameWindowLength = 40;
export const slowMedianMilliseconds = 55;
export const provingMilliseconds = 5000;

/** What the guard holds of a figure it has not proven: its last frame intervals and the milliseconds judged so far. */
export interface FrameRecord {
	readonly window: readonly number[];
	readonly judgedMilliseconds: number;
}

/** What the guard holds before a figure's first frame. */
export const noFrames: FrameRecord = { window: [], judgedMilliseconds: 0 };

/** The record with `interval` as the newest of its window; once the window is full the oldest is dropped and the interval is judged. */
export function recordFrameInterval(record: FrameRecord, interval: number): FrameRecord {
	const window = [...record.window.slice(-(frameWindowLength - 1)), interval];
	const judged = window.length === frameWindowLength ? Math.min(interval, slowMedianMilliseconds) : 0;
	return { window, judgedMilliseconds: record.judgedMilliseconds + judged };
}

/** The record after a time in which no frame was drawn: the window starts anew and the judged time stays. */
export function afterPause(record: FrameRecord): FrameRecord {
	return { ...record, window: [] };
}

/**
 * Whether the window holds a full set of intervals whose median is above the slow median. For an even count the median is the upper
 * of the two middle values (the sorted entry at half the count).
 */
export function isSlow(window: readonly number[]): boolean {
	if (window.length < frameWindowLength) return false;
	const sorted = [...window].sort((first, second) => first - second);
	return sorted[Math.floor(sorted.length / 2)] > slowMedianMilliseconds;
}

/** What the frames say of a figure; `slow` goes before `proven`. */
export type FrameVerdict = 'undecided' | 'slow' | 'proven';

export function judgeFrames({ window, judgedMilliseconds }: FrameRecord): FrameVerdict {
	if (isSlow(window)) return 'slow';
	return judgedMilliseconds >= provingMilliseconds ? 'proven' : 'undecided';
}
