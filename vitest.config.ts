import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

/** The browser test files whose page must have had no user gesture. */
const withoutGesture = ['src/**/*.nogesture.browser.test.ts'];

export default defineConfig({
	test: {
		sequence: { shuffle: true },
		projects: [
			{
				test: {
					name: 'node',
					include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
					exclude: ['src/**/*.browser.test.ts']
				}
			},
			{
				test: {
					name: 'browser',
					include: ['src/**/*.browser.test.ts'],
					browser: {
						enabled: true,
						headless: true,
						provider: playwright(),
						// The files of an instance share one page, and a click in one of them stays with that page for good.
						instances: [
							{ browser: 'chromium', exclude: withoutGesture },
							{ browser: 'chromium', name: 'browser without a gesture', include: withoutGesture }
						]
					}
				}
			}
		],
		coverage: {
			provider: 'v8',
			reporter: ['lcov', 'text-summary'],
			include: ['src/**'],
			exclude: ['src/**/*.test.ts'],
			thresholds: { branches: 100 }
		}
	}
});
