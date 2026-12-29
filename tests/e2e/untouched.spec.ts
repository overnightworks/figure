// A page nobody has touched. Every call that runs script in a page counts as a user's gesture, and so does each snapshot a trace or a
// screenshot takes, so this file records neither, and the page runs its case itself and tells its end on the console.
import { expect, test } from '@playwright/test';
import { buildConformantVrm } from '../figureFixtures.js';
import { answeringPeer } from '../videoPeer.js';
import { useConsumer, type BuiltConsumer } from './build-consumer.js';
import { drawingTimeout, origin, scriptPolicy, serveLookPage } from './serve-consumer.js';

test.use({ launchOptions: { args: ['--autoplay-policy=document-user-activation-required'] }, trace: 'off', screenshot: 'off' });

test.describe('the packed look step in a page nobody has touched', () => {
	let consumer: BuiltConsumer;
	test.beforeAll(async () => {
		consumer = await useConsumer();
	});
	test.afterAll(() => consumer.remove());

	test('shows a muted video, ends it after the call that unmutes it, and brings the figure back', async ({ page, browser }) => {
		// The video service's side plays in a page of its own, where running script is no harm.
		const service = await browser.newPage();
		const { pageErrors } = await serveLookPage(page, consumer.bundleDirectory, buildConformantVrm());
		await page.route(`${origin}/video`, async (route) => {
			const headers = { 'Content-Security-Policy': scriptPolicy, Location: '/video' };
			if (route.request().method() === 'DELETE') return route.fulfill({ status: 204, headers });
			const viewer = await service.evaluateHandle(answeringPeer, route.request().postData()!);
			return route.fulfill({ status: 201, headers, body: await viewer.evaluate(({ sdp }) => sdp) });
		});
		const back = page.waitForEvent('console', { predicate: (message) => message.text() === 'the figure is back', timeout: drawingTimeout });

		await page.goto(`${origin}/look.html?unmute-untouched`);
		await back;

		await expect(page.locator('#host')).toHaveAttribute('data-reports', 'shown figure, shown video, unmute returned, ended video closed while shown, shown figure');
		expect(await page.evaluate(() => window.securityPolicyViolations)).toEqual([]);
		expect(pageErrors).toEqual([]);
		await service.close();
	});
});
