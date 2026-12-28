import type { ContentScriptContext } from '#imports';
import type { ActivityButtonConfig } from '@/components/common/activity-buttons.ts';
import { initActivityButtons } from '@/components/common/activity-buttons.ts';
import type { ActivityTrail } from '@/utils/activity-trail.ts';
import { newActivityTrail } from '@/utils/activity-trail.ts';
import { paths } from '@/utils/paths.ts';
import type { ComponentFeature } from '@/utils/types.ts';

export const FAVORITE_LINK = 'oj_favorite_link';
export const FLAG_LINK = 'oj_flag_link';

export const activities: ComponentFeature = {
	id: 'activities',
	loginRequired: true,
	main(ctx) {
		const { username } = activities;
		if (!username) {
			return;
		}

		const activityTrail = newActivityTrail();

		return Promise.all([
			Promise.resolve().then(() =>
				init(ctx, document, activityTrail, {
					buttonClass: FAVORITE_LINK,
					buttonLabels: { active: 'unfavorite', inactive: 'favorite' },
					componentType: 'favorite',
				})
			),
			Promise.resolve().then(() =>
				init(ctx, document, activityTrail, {
					buttonClass: FLAG_LINK,
					buttonLabels: { active: 'unflag', inactive: 'flag' },
					componentType: 'flag',
				})
			),
		]);
	},
	matches: [`${paths.base}/*`],
	runAt: 'document_end',
};

const init = async (
	ctx: ContentScriptContext,
	doc: Document,
	activityTrail: ActivityTrail,
	config: ActivityButtonConfig
) => {
	let cleanupButtons: (() => void) | undefined;

	// Every time the ActivityTrail is updated, we want to update the
	// status of the buttons on the page.
	const activityTrailListener = async (): Promise<void> => {
		if (cleanupButtons) {
			cleanupButtons();
		}

		cleanupButtons = await initActivityButtons(
			doc,
			window.location.pathname,
			activityTrail,
			config
		);
	};

	await activityTrailListener();

	activityTrail.addListener(activityTrailListener);

	ctx.onInvalidated(() => {
		activityTrail.removeListener(activityTrailListener);
		if (cleanupButtons) {
			cleanupButtons();
		}
	});
};
