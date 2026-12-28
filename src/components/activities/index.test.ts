import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentScriptContext } from '#imports';
import { activities } from '@/components/activities/index.ts';
import { initActivityButtons } from '@/components/common/activity-buttons.ts';
import { getRequiredItem } from '@/test/required-item.ts';
import type { ActivityTrail } from '@/utils/activity-trail';
import { newActivityTrail } from '@/utils/activity-trail';

vi.mock('@/components/common/activity-buttons', () => ({
	initActivityButtons: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock('@/utils/activity-trail', () => ({
	ActivityId: {
		FavoriteComments: 8,
		FavoriteSubmissions: 7,
		FlagsComments: 4,
		FlagsSubmissions: 3,
	},
	newActivityTrail: vi.fn(),
}));

describe('activities component', () => {
	let mockCtx: ContentScriptContext;
	let cleanupFunctions: Array<() => void>;
	let mockActivityTrail: {
		addListener: ReturnType<typeof vi.fn>;
		removeListener: ReturnType<typeof vi.fn>;
	};

	beforeEach(() => {
		document.body.innerHTML = '';
		cleanupFunctions = [];

		mockCtx = {
			onInvalidated: vi.fn((callback: () => void) => {
				cleanupFunctions.push(callback);
			}),
		} as unknown as ContentScriptContext;

		mockActivityTrail = {
			addListener: vi.fn(),
			removeListener: vi.fn(),
		};

		vi.mocked(newActivityTrail).mockReturnValue(mockActivityTrail as unknown as ActivityTrail);

		vi.clearAllMocks();
	});

	describe('metadata', () => {
		it('should have correct id', () => {
			expect(activities.id).toBe('activities');
		});

		it('should require login', () => {
			expect(activities.loginRequired).toBe(true);
		});

		it('should match all paths', () => {
			expect(activities.matches).toEqual(['https://news.ycombinator.com/*']);
		});

		it('should run at document_end', () => {
			expect(activities.runAt).toBe('document_end');
		});
	});

	describe('main', () => {
		it('should return early if no username is found', async () => {
			const result = await activities.main(mockCtx);

			expect(result).toBeUndefined();
			expect(newActivityTrail).not.toHaveBeenCalled();
		});

		it('should create activity trail when username exists', async () => {
			activities.username = 'testuser';
			await activities.main(mockCtx);

			expect(newActivityTrail).toHaveBeenCalledTimes(1);
		});

		it('should initialize favorite and flag buttons', async () => {
			activities.username = 'testuser';
			await activities.main(mockCtx);

			expect(initActivityButtons).toHaveBeenCalledTimes(2);

			// Check favorite button config
			expect(initActivityButtons).toHaveBeenCalledWith(
				document,
				window.location.pathname,
				mockActivityTrail,
				{
					buttonClass: 'oj_favorite_link',
					buttonLabels: { active: 'unfavorite', inactive: 'favorite' },
					componentType: 'favorite',
				}
			);

			// Check flag button config
			expect(initActivityButtons).toHaveBeenCalledWith(
				document,
				window.location.pathname,
				mockActivityTrail,
				{
					buttonClass: 'oj_flag_link',
					buttonLabels: { active: 'unflag', inactive: 'flag' },
					componentType: 'flag',
				}
			);
		});

		it('should add activity trail listeners', async () => {
			activities.username = 'testuser';
			await activities.main(mockCtx);

			expect(mockActivityTrail.addListener).toHaveBeenCalledTimes(2);
		});

		it('should cleanup buttons when activity trail updates', async () => {
			activities.username = 'testuser';
			const mockCleanup1 = vi.fn();
			const mockCleanup2 = vi.fn();
			let callCount = 0;

			vi.mocked(initActivityButtons).mockImplementation(() => {
				callCount += 1;
				return Promise.resolve(callCount === 1 ? mockCleanup1 : mockCleanup2);
			});

			await activities.main(mockCtx);

			// Get the activity trail listeners that were added
			const [favoriteListener] = getRequiredItem(mockActivityTrail.addListener.mock.calls, 0);
			const [flagListener] = getRequiredItem(mockActivityTrail.addListener.mock.calls, 1);

			// Reset call counts
			vi.mocked(initActivityButtons).mockClear();

			// Trigger listeners (simulating activity trail update)
			await favoriteListener();
			await flagListener();

			// Should re-initialize buttons
			expect(initActivityButtons).toHaveBeenCalledTimes(2);

			// Trigger again to ensure cleanup is called
			await favoriteListener();
			await flagListener();

			// Previous cleanup functions should be called
			expect(mockCleanup1).toHaveBeenCalled();
			expect(mockCleanup2).toHaveBeenCalled();
		});

		it('should cleanup on context invalidation', async () => {
			activities.username = 'testuser';

			const mockCleanupFavorite = vi.fn();
			const mockCleanupFlag = vi.fn();
			let callCount = 0;

			vi.mocked(initActivityButtons).mockImplementation(() => {
				callCount += 1;
				return Promise.resolve(callCount === 1 ? mockCleanupFavorite : mockCleanupFlag);
			});

			await activities.main(mockCtx);

			expect(mockCtx.onInvalidated).toHaveBeenCalled();

			// Trigger invalidation
			for (const cleanup of cleanupFunctions) {
				cleanup();
			}

			// Should remove listeners
			expect(mockActivityTrail.removeListener).toHaveBeenCalledTimes(2);

			// Should call cleanup functions
			expect(mockCleanupFavorite).toHaveBeenCalled();
			expect(mockCleanupFlag).toHaveBeenCalled();
		});
	});
});
