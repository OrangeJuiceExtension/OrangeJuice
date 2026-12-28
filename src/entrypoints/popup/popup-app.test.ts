import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from '#imports';
import { browser } from '#imports';
import type { DarkModePreference } from '@/utils/dark-mode.ts';
import { getDarkModePreference } from '@/utils/dark-mode.ts';
import {
	getEnableFocusBoxPreference,
	getOpenStoryNewTabPreference,
	getReadStoriesVisibilityPreference,
	getShowHiddenStoriesOptionPreference,
	READ_STORIES_VISIBILITY,
	setEnableFocusBoxPreference,
	setOpenStoryNewTabPreference,
	setReadStoriesVisibilityPreference,
	setShowHiddenStoriesOptionPreference,
} from '@/utils/preferences.ts';
import { renderPopupApp } from './popup-app.tsx';

vi.mock('@/utils/dark-mode.ts', () => ({
	getDarkModePreference: vi.fn(async () => 'light'),
}));

vi.mock('@/utils/preferences.ts', () => ({
	ENABLE_FOCUS_BOX_STORAGE_KEY: 'enableFocusBox',
	getEnableFocusBoxPreference: vi.fn(async () => true),
	getOpenStoryNewTabPreference: vi.fn(async () => true),
	getReadStoriesVisibilityPreference: vi.fn(async () => 0),
	getShowHiddenStoriesOptionPreference: vi.fn(async () => true),
	OPEN_STORY_NEW_TAB_STORAGE_KEY: 'openStoryNewTab',
	READ_STORIES_VISIBILITY: {
		DIM: 2,
		HIDE: 0,
		STRIKETHROUGH: 1,
	},
	READ_STORIES_VISIBILITY_STORAGE_KEY: 'readStoriesVisibility',
	SHOW_HIDDEN_STORIES_OPTION_STORAGE_KEY: 'showHiddenStoriesOption',
	setEnableFocusBoxPreference: vi.fn(async () => {}),
	setOpenStoryNewTabPreference: vi.fn(async () => {}),
	setReadStoriesVisibilityPreference: vi.fn(async () => {}),
	setShowHiddenStoriesOptionPreference: vi.fn(async () => {}),
}));

const tab: Browser.tabs.Tab = {
	active: true,
	autoDiscardable: true,
	discarded: false,
	frozen: false,
	groupId: -1,
	highlighted: true,
	incognito: false,
	index: 0,
	lastAccessed: 0,
	pinned: false,
	selected: true,
	windowId: 1,
};

describe('renderPopupApp', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
		vi.clearAllMocks();
		vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ ...tab, id: 123 }]);
		vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(undefined);
	});

	it.each<{ expectedClass: string; name: string; storedTheme: DarkModePreference }>([
		{
			expectedClass: 'oj-popup oj-popup--light',
			name: 'uses the default light theme when storage is empty',
			storedTheme: 'light' satisfies DarkModePreference,
		},
		{
			expectedClass: 'oj-popup oj-popup--dark',
			name: 'uses the stored dark theme when available',
			storedTheme: 'dark' satisfies DarkModePreference,
		},
	])('$name', async ({ storedTheme, expectedClass }) => {
		vi.mocked(getDarkModePreference).mockResolvedValueOnce(storedTheme);
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const popup = root.querySelector('main.oj-popup');
		expect(popup?.className).toBe(expectedClass);
		expect(popup?.querySelector('.oj-popup__title')?.textContent).toBe('Preferences');
		const brand = popup?.querySelector<HTMLAnchorElement>('.oj-popup__brand');
		expect(brand?.textContent).toBe('Orange Juice');
		expect(brand?.href).toBe('https://oj-hn.com/');
		expect(brand?.target).toBe('_blank');
		expect(brand?.rel).toBe('noopener');
		const welcomeLink = popup?.querySelector<HTMLAnchorElement>('.oj-popup__welcome-link');
		expect(welcomeLink?.textContent).toBe('Welcome guide');
		expect(welcomeLink?.href).toBe('chrome-extension://test-extension-id/welcome.html');
		expect(welcomeLink?.target).toBe('_blank');
		expect(welcomeLink?.rel).toBe('noopener');
	});

	it('loads the focus box preference enabled by default', async () => {
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>('input[name="enableFocusBox"]');
		expect(checkbox?.checked).toBe(true);
		expect(getEnableFocusBoxPreference).toHaveBeenCalledTimes(1);
	});

	it('loads the show hidden stories option preference enabled by default', async () => {
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const checkboxes = Array.from(
			root.querySelectorAll<HTMLInputElement>('input.oj-popup__checkbox')
		);
		expect(checkboxes[0]?.name).toBe('showHiddenStoriesOption');
		expect(checkboxes[0]?.checked).toBe(true);
		expect(getShowHiddenStoriesOptionPreference).toHaveBeenCalledTimes(1);
	});

	it('loads the open story in new tab preference enabled by default', async () => {
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>('input[name="openStoryNewTab"]');
		expect(checkbox?.checked).toBe(true);
		expect(getOpenStoryNewTabPreference).toHaveBeenCalledTimes(1);
	});

	it('loads the read stories visibility preference into the dropdown', async () => {
		vi.mocked(getReadStoriesVisibilityPreference).mockResolvedValueOnce(
			READ_STORIES_VISIBILITY.STRIKETHROUGH
		);
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const select = root.querySelector<HTMLSelectElement>(
			'select[name="readStoriesVisibility"]'
		);
		expect(select?.value).toBe(String(READ_STORIES_VISIBILITY.STRIKETHROUGH));
		expect(getReadStoriesVisibilityPreference).toHaveBeenCalledTimes(1);
	});

	it('groups the read stories settings together', async () => {
		const root = document.createElement('div');

		await renderPopupApp(document, root);

		const group = root.querySelector<HTMLElement>('.oj-popup__group');
		expect(group?.querySelector('.oj-popup__group-title')?.textContent).toBe('Read stories');
		expect(group?.querySelector('input[name="showHiddenStoriesOption"]')).not.toBeNull();
		expect(group?.querySelector('select[name="readStoriesVisibility"]')).not.toBeNull();
	});

	it('persists checkbox changes', async () => {
		const root = document.createElement('div');
		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>('input[name="enableFocusBox"]');
		if (!checkbox) {
			throw new Error('Expected focus box checkbox to exist');
		}

		checkbox.checked = false;
		checkbox.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(browser.tabs.sendMessage).toHaveBeenCalledWith(123, {
				type: 'oj:preferences-updated',
			});
		});
		expect(setEnableFocusBoxPreference).toHaveBeenCalledWith(false);
	});

	it('persists show hidden stories option changes', async () => {
		const root = document.createElement('div');
		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>(
			'input[name="showHiddenStoriesOption"]'
		);
		if (!checkbox) {
			throw new Error('Expected show hidden stories option checkbox to exist');
		}

		checkbox.checked = false;
		checkbox.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(browser.tabs.sendMessage).toHaveBeenCalledWith(123, {
				type: 'oj:preferences-updated',
			});
		});
		expect(setShowHiddenStoriesOptionPreference).toHaveBeenCalledWith(false);
	});

	it('persists open story in new tab changes', async () => {
		const root = document.createElement('div');
		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>('input[name="openStoryNewTab"]');
		if (!checkbox) {
			throw new Error('Expected open story in new tab checkbox to exist');
		}

		checkbox.checked = false;
		checkbox.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(browser.tabs.sendMessage).toHaveBeenCalledWith(123, {
				type: 'oj:preferences-updated',
			});
		});
		expect(setOpenStoryNewTabPreference).toHaveBeenCalledWith(false);
	});

	it('persists read stories visibility changes', async () => {
		const root = document.createElement('div');
		await renderPopupApp(document, root);

		const select = root.querySelector<HTMLSelectElement>(
			'select[name="readStoriesVisibility"]'
		);
		if (!select) {
			throw new Error('Expected read stories visibility select to exist');
		}

		select.value = String(READ_STORIES_VISIBILITY.DIM);
		select.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(browser.tabs.sendMessage).toHaveBeenCalledWith(123, {
				type: 'oj:preferences-updated',
			});
		});
		expect(setReadStoriesVisibilityPreference).toHaveBeenCalledWith(
			READ_STORIES_VISIBILITY.DIM
		);
	});

	it('skips notifying the tab when there is no active tab id', async () => {
		vi.mocked(browser.tabs.query).mockImplementationOnce(async () => [tab]);
		const root = document.createElement('div');
		await renderPopupApp(document, root);

		const checkbox = root.querySelector<HTMLInputElement>('input[name="enableFocusBox"]');
		if (!checkbox) {
			throw new Error('Expected focus box checkbox to exist');
		}

		checkbox.checked = false;
		checkbox.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(setEnableFocusBoxPreference).toHaveBeenCalledWith(false);
		});
		expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
	});
});
