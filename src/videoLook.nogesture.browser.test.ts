// The files of this browser instance are never clicked in, so the browser refuses an unmuted video here as it does in a page a person has not touched.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ended, removeLookHosts, showReported, shown } from '../tests/browserCanvas.js';
import { buildConformantVrm } from '../tests/figureFixtures.js';
import { scriptFetch } from '../tests/lookNetwork.js';
import { videoSession, type VideoSession } from '../tests/videoRoute.js';
import type { FigureLook, LookHandle } from './lookOptions.js';

const figure: FigureLook = { kind: 'figure', path: '/looks/figure.vrm' };

describe('a video look in a page without a gesture', { timeout: 60_000 }, () => {
	const steps: LookHandle[] = [];
	const sessions: VideoSession[] = [];

	afterEach(() => {
		steps.splice(0).forEach((step) => step.dispose());
		sessions.splice(0).forEach((session) => session.close());
		removeLookHosts();
		vi.restoreAllMocks();
	});

	/** A step with the figure shown and a video session ready to be ordered ahead of it. */
	async function figureShown() {
		const session = videoSession();
		sessions.push(session);
		scriptFetch({ [figure.path]: buildConformantVrm(), [session.look.path]: session.route });
		const look = showReported([figure]);
		steps.push(look.step);
		await look.reported(shown(figure));
		return { ...look, video: session.look };
	}

	it('ends an unmuted video as closed and keeps the figure', async () => {
		const look = await figureShown();

		look.step.order([look.video, figure]);

		await look.reported(shown(figure), ended(look.video, 'closed'));
		expect(look.elements()).toEqual(['CANVAS']);
	});

	it('shows a muted video, and ends it after the call that unmutes it, never inside it', async () => {
		const look = await figureShown();
		look.step.mute(true);
		look.step.order([look.video, figure]);
		await look.reported(shown(figure), shown(look.video));

		look.step.mute(false);

		expect(look.reports).toHaveLength(2);
		await look.reported(shown(figure), shown(look.video), ended(look.video, 'closed', true), shown(figure));
		expect(look.elements()).toEqual(['CANVAS']);
	});

	it('never shows a video unmuted while it loads, and keeps the figure', async () => {
		const look = await figureShown();
		look.step.mute(true);
		look.step.order([look.video, figure]);
		await vi.waitFor(() => expect(look.host.querySelector('video')).not.toBeNull(), { interval: 1 });

		look.step.mute(false);

		await look.reported(shown(figure), ended(look.video, 'closed'));
		expect(look.elements()).toEqual(['CANVAS']);
	});
});
