import type { ContentScriptContext } from '#imports';
import { browser, defineContentScript } from '#imports';
import { activities } from '@/components/activities/index.ts';
import { comments } from '@/components/comment/index.ts';
import { follow } from '@/components/follow/index.ts';
import { footer } from '@/components/footer/index.ts';
import { navbar } from '@/components/navbar/index.ts';
import { past } from '@/components/past/index.ts';
import { story } from '@/components/story/index.ts';
import { submit } from '@/components/submit/index.ts';
import { user } from '@/components/user/index.ts';
import { createClientServices } from '@/services/manager.ts';
import { newActivityFetcher } from '@/utils/activity-fetcher.ts';
import { enableDarkMode } from '@/utils/dark-mode.ts';
import { dom } from '@/utils/dom.ts';
import {
	notifyPreferencesUpdated,
	PREFERENCES_UPDATED_MESSAGE_TYPE,
} from '@/utils/preferences-live.ts';
import { syncStoredTopbarColor } from '@/utils/topbar-color.ts';
import { version } from '../../../package.json';
import './global.css';
import { common } from '@/components/common/index.ts';
import { loginTemplate } from '@/components/user/login-template.ts';
import { topcolorsTemplate } from '@/components/user/topcolors-template.tsx';

const components: ComponentFeature[] = [
	common,
	activities,
	comments,
	submit,
	follow,
	user,
	past,
	navbar,
	footer,
	story,
];

const urlMatchesPattern = (url: string, pattern: string): boolean => {
	// Convert glob pattern to regex
	const regexPattern = pattern
		.replace(/[.+^${}()|[\]\\]/gu, '\\$&') // Escape special regex chars
		.replace(/\*/gu, '.*') // Convert * to .*
		.replace(/\?/gu, '.'); // Convert ? to '.'

	return new RegExp(`^${regexPattern}$`, 'u').test(url);
};

const startActivityFetcher = async (username: string | undefined): Promise<void> => {
	try {
		if (!username) {
			return;
		}

		const activityFetcher = newActivityFetcher(username);
		await activityFetcher.start();
	} catch (e) {
		console.error({ e, error: 'Failed to start activity fetcher' });
	}
};

const runComponent = async (
	component: ComponentFeature,
	ctx: ContentScriptContext,
	currentUrl: string,
	username: string | undefined
): Promise<void> => {
	const hasMatchingPattern =
		Array.isArray(component.matches) &&
		component.matches.some((pattern) => urlMatchesPattern(currentUrl, pattern));
	if (!hasMatchingPattern) {
		return;
	}

	component.version = version;
	component.username = username;

	try {
		await component.main(ctx);
	} catch (e) {
		console.error({
			component: component.id,
			e,
			error: 'Failed to run component',
			stack: (e as Error).stack,
		});
	}
};

export default defineContentScript({
	async main(ctx: ContentScriptContext): Promise<void> {
		const messageHandler = (message: unknown) => {
			if (
				typeof message === 'object' &&
				message !== null &&
				'type' in message &&
				message.type === PREFERENCES_UPDATED_MESSAGE_TYPE
			) {
				notifyPreferencesUpdated().catch((error: unknown) => {
					console.error({
						error: 'Failed to update preferences live',
						errorDetail: error,
					});
				});
			}
		};
		browser.runtime.onMessage.addListener(messageHandler);
		ctx.onInvalidated(() => {
			browser.runtime.onMessage.removeListener(messageHandler);
		});

		createClientServices();

		const currentUrl = window.location.href;
		const username = await dom.getUsername(document.body);
		const componentUsername = username ?? undefined;

		await topcolorsTemplate(document);
		await loginTemplate(document, username ?? null);
		await syncStoredTopbarColor(document);
		dom.ensureTopBarReadableText(document);
		await enableDarkMode();

		await Promise.all([
			startActivityFetcher(username),
			...components.map((component) =>
				runComponent(component, ctx, currentUrl, componentUsername)
			),
		]);
	},
	matches: ['https://news.ycombinator.com/*'],
	runAt: 'document_end',
});
