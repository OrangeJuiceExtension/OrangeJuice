import path from 'node:path';
import type { BrowserContext } from '@playwright/test';
import { test as base, chromium } from '@playwright/test';

const pathToExtension = path.resolve('.output/chrome-mv3');

export const test = base.extend<{
	context: BrowserContext;
	extensionId: string;
}>({
	// biome-ignore lint/correctness/noEmptyPattern: who cares
	context: async ({}, use) => {
		const context = await chromium.launchPersistentContext('', {
			args: [
				`--disable-extensions-except=${pathToExtension}`,
				`--load-extension=${pathToExtension}`,
			],
			headless: false,
		});
		await use(context);
		await context.close();
	},
	extensionId: async ({ context }, use) => {
		let background: { url: () => string } | undefined;
		if (pathToExtension.endsWith('-mv3')) {
			[background] = context.serviceWorkers();
			if (!background) {
				background = await context.waitForEvent('serviceworker');
			}
		} else {
			[background] = context.backgroundPages();
			if (!background) {
				background = await context.waitForEvent('backgroundpage');
			}
		}

		const extensionId = new URL(background.url()).hostname;
		await use(extensionId);
	},
});
export const { expect } = test;
