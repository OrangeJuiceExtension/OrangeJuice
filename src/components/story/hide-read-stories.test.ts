import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentScriptContext } from '#imports';
import { browser } from '#imports';
import { createClientServices } from '@/services/manager.ts';
import { ReadStoriesService } from '@/services/read-stories-service.ts';
import { stripFixtureElements } from '@/test/fixture-html.ts';
import { getRequiredItem } from '@/test/required-item.ts';
import lStorage from '@/utils/local-storage.ts';
import type { ReadStoriesVisibilityPreference } from '@/utils/preferences.ts';
import {
	getReadStoriesVisibilityPreference,
	getShowHiddenStoriesOptionPreference,
	READ_STORIES_VISIBILITY,
} from '@/utils/preferences.ts';
import { registerPreferencesUpdateHandler } from '@/utils/preferences-live.ts';
import type { StorageState } from './hide-read-stories.ts';
import {
	applyReadStoriesVisibility,
	createCheckbox,
	hideReadStories,
	hideReadStoriesOnce,
	hideStories,
	setupCheckbox,
	showStories,
} from './hide-read-stories.ts';
import { HNStory } from './hn-story.ts';
import { StoryData } from './story-data.ts';

vi.mock('@/services/manager.ts', () => ({
	createClientServices: vi.fn(),
}));

vi.mock('@/utils/preferences.ts', () => ({
	getReadStoriesVisibilityPreference: vi.fn(async () => 0),
	getShowHiddenStoriesOptionPreference: vi.fn(async () => true),
	READ_STORIES_VISIBILITY: {
		DIM: 2,
		HIDE: 0,
		STRIKETHROUGH: 1,
	},
}));

vi.mock('@/utils/preferences-live.ts', () => ({
	registerPreferencesUpdateHandler: vi.fn(),
}));

const STORY_LIST_HTML_REGEX = /class="itemlist"/u;
const homepageHtml = stripFixtureElements(
	readFileSync(
		join(import.meta.dirname, '..', '..', 'utils', '__fixtures__', 'hn-homepage.html'),
		'utf-8'
	)
);
const storiesWithBigboxHtml = readFileSync(
	join(import.meta.dirname, '__fixtures__', 'stories-with-bigbox.html'),
	'utf-8'
);
const emptyPageHtml = readFileSync(
	join(import.meta.dirname, '__fixtures__', 'empty-page.html'),
	'utf-8'
);

describe('hide_read_stories', () => {
	let service: ReadStoriesService;
	let mockGetVisitsForHideReadStories: ReturnType<typeof vi.fn>;

	const createStoryData = (): StoryData => {
		const wrapper = document.createElement('div');
		const table = document.createElement('table');
		const tbody = document.createElement('tbody');
		const bigboxRow = document.createElement('tr');
		const bigboxCell = document.createElement('td');
		const bigbox = document.createElement('div');
		bigbox.id = 'bigbox';
		bigboxCell.append(bigbox);
		bigboxRow.append(bigboxCell);
		tbody.append(bigboxRow);

		const createStoryRows = (id: string, title: string): HTMLElement => {
			const storyRow = document.createElement('tr');
			storyRow.className = 'athing';
			storyRow.id = id;
			storyRow.innerHTML = `<td><span class="titleline"><a href="https://example.com/${id}">${title}</a></span></td>`;

			const subtextRow = document.createElement('tr');
			subtextRow.innerHTML = '<td class="subtext"></td>';

			const spacerRow = document.createElement('tr');
			spacerRow.innerHTML = '<td></td>';

			tbody.append(storyRow, subtextRow, spacerRow);
			return storyRow;
		};

		const firstStoryRow = createStoryRows('story-1', 'Story one');
		createStoryRows('story-2', 'Story two');

		table.append(tbody);
		wrapper.append(table);
		document.body.append(wrapper);

		return new StoryData(bigbox, [firstStoryRow]);
	};

	beforeEach(() => {
		document.body.innerHTML = '';
		lStorage.clear();
		vi.clearAllMocks();
		mockGetVisitsForHideReadStories = vi.fn();
		vi.mocked(createClientServices).mockReturnValue({
			getReadStoriesService: () => ({
				getVisits: mockGetVisitsForHideReadStories,
			}),
		} as unknown as ReturnType<typeof createClientServices>);
		vi.mocked(getReadStoriesVisibilityPreference).mockResolvedValue(
			READ_STORIES_VISIBILITY.HIDE
		);
		vi.mocked(getShowHiddenStoriesOptionPreference).mockResolvedValue(true);
		vi.mocked(registerPreferencesUpdateHandler).mockImplementation(() => {});
		service = new ReadStoriesService();
	});

	afterEach(() => {
		document.body.innerHTML = '';
		lStorage.clear();
	});

	describe('DOM manipulation', () => {
		it('should parse homepage HTML and find elements', () => {
			const div = document.createElement('div');
			div.innerHTML = homepageHtml;
			document.body.appendChild(div);

			const hnmain = div.querySelector('#hnmain');
			expect(hnmain).not.toBeNull();

			const itemlist = div.querySelector('.itemlist');
			expect(itemlist).not.toBeNull();
		});

		it('should hide story rows when stories are provided', () => {
			const storyRow = document.createElement('tr');
			storyRow.id = '12345678';
			document.body.appendChild(storyRow);

			const subtextRow = document.createElement('tr');
			storyRow.after(subtextRow);

			const spacerRow = document.createElement('tr');
			subtextRow.after(spacerRow);

			const story = new HNStory(storyRow);

			expect(storyRow.style.display).toBe('');
			expect(subtextRow.style.display).toBe('');
			expect(spacerRow.style.display).toBe('');

			hideStories([story]);

			expect(storyRow.style.display).toBe('none');
			expect(subtextRow.style.display).toBe('none');
			expect(spacerRow.style.display).toBe('none');
		});

		it('should show story rows when stories are provided', () => {
			const storyRow = document.createElement('tr');
			storyRow.id = '87654321';
			storyRow.style.display = 'none';
			document.body.appendChild(storyRow);

			const subtextRow = document.createElement('tr');
			subtextRow.style.display = 'none';
			storyRow.after(subtextRow);

			const spacerRow = document.createElement('tr');
			spacerRow.style.display = 'none';
			subtextRow.after(spacerRow);

			const story = new HNStory(storyRow);

			showStories([story]);

			expect(storyRow.style.display).toBe('');
			expect(subtextRow.style.display).toBe('');
			expect(spacerRow.style.display).toBe('');
		});

		it('should handle empty story list gracefully', () => {
			expect(() => {
				hideStories([]);
			}).not.toThrow();
		});

		it('should strikethrough the story title when configured', () => {
			const storyRow = document.createElement('tr');
			storyRow.id = 'strike-story';
			storyRow.innerHTML = '<td><span class="titleline"><a href="#">Story</a></span></td>';
			document.body.appendChild(storyRow);

			const story = new HNStory(storyRow);
			const titleLink = storyRow.querySelector<HTMLAnchorElement>('span.titleline > a');

			applyReadStoriesVisibility([story], READ_STORIES_VISIBILITY.STRIKETHROUGH);

			expect(titleLink?.style.textDecoration).toBe('line-through');
			expect(storyRow.style.display).toBe('');
		});

		it('should dim the story title when configured', () => {
			const storyRow = document.createElement('tr');
			storyRow.id = 'dim-story';
			storyRow.innerHTML = '<td><span class="titleline"><a href="#">Story</a></span></td>';
			document.body.appendChild(storyRow);

			const story = new HNStory(storyRow);
			const titleLink = storyRow.querySelector<HTMLAnchorElement>('span.titleline > a');

			applyReadStoriesVisibility([story], READ_STORIES_VISIBILITY.DIM);

			expect(titleLink?.style.opacity).toBe('0.45');
			expect(storyRow.style.display).toBe('');
		});

		it('should handle story without subtext or spacer rows', () => {
			const storyRow = document.createElement('tr');
			storyRow.id = 'lonely-story';
			document.body.appendChild(storyRow);

			const story = new HNStory(storyRow);

			expect(() => {
				hideStories([story]);
			}).not.toThrow();

			expect(storyRow.style.display).toBe('none');
		});
	});

	describe('checkbox creation', () => {
		it.each([
			{
				labelText: 'Hide read stories',
				visibility: READ_STORIES_VISIBILITY.HIDE,
			},
			{
				labelText: 'Strikethrough read stories',
				visibility: READ_STORIES_VISIBILITY.STRIKETHROUGH,
			},
			{
				labelText: 'Dim read stories',
				visibility: READ_STORIES_VISIBILITY.DIM,
			},
		])('should create checkbox with the $labelText label', ({ labelText, visibility }) => {
			const { row, checkbox } = createCheckbox(document, visibility);

			expect(checkbox.type).toBe('checkbox');
			expect(checkbox.id).toBe('oj-hide-read-stories');
			expect(checkbox.style.marginRight).toBe('5px');

			const label = row.querySelector('label');
			expect(label).not.toBeNull();
			expect(label?.style.cursor).toBe('pointer');
			expect(label?.style.userSelect).toBe('none');
			expect(label?.textContent).toBe(labelText);
		});

		it('should have correct cell styling', () => {
			const { row } = createCheckbox(document, READ_STORIES_VISIBILITY.HIDE);
			const cell = row.querySelector('td');

			expect(cell).not.toBeNull();
			expect(cell?.style.paddingLeft).toBe('5px');
			expect(cell?.style.paddingBottom).toBe('5px');
		});
	});

	describe('feature interactions', () => {
		it('keeps visited stories visible until the page checkbox is checked', async () => {
			const storyData = createStoryData();
			const [visitedStory] = storyData.hnStories;
			assert.isDefined(visitedStory);
			mockGetVisitsForHideReadStories.mockResolvedValue([
				{ id: visitedStory.id, latestVisit: {} },
			]);
			vi.mocked(getReadStoriesVisibilityPreference).mockResolvedValue(
				READ_STORIES_VISIBILITY.DIM
			);
			const ctx = { onInvalidated: vi.fn() } as unknown as ContentScriptContext;

			await hideReadStories(ctx, document, storyData);

			const checkbox = document.querySelector<HTMLInputElement>('#oj-hide-read-stories');
			const titleLink =
				visitedStory.storyRow.querySelector<HTMLAnchorElement>('span.titleline > a');
			expect(checkbox?.checked).toBe(false);
			expect(titleLink?.style.opacity).toBe('');
			expect(visitedStory.storyRow.style.display).toBe('');

			if (!checkbox) {
				throw new Error('Expected page checkbox to exist');
			}

			checkbox.checked = true;
			checkbox.dispatchEvent(new Event('change', { bubbles: true }));

			await vi.waitFor(() => {
				expect(titleLink?.style.opacity).toBe('0.45');
			});
			expect(await lStorage.getItem<StorageState>('oj_hide_read_stories')).toEqual({
				checkbox: true,
			});
		});

		it('updates checked stories when the read stories visibility preference changes', async () => {
			let currentVisibility: ReadStoriesVisibilityPreference =
				READ_STORIES_VISIBILITY.STRIKETHROUGH;
			vi.mocked(getReadStoriesVisibilityPreference).mockImplementation(
				async () => currentVisibility
			);
			await lStorage.setItem<StorageState>('oj_hide_read_stories', { checkbox: true });

			const storyData = createStoryData();
			const [visitedStory] = storyData.hnStories;
			assert.isDefined(visitedStory);
			mockGetVisitsForHideReadStories.mockResolvedValue([
				{ id: visitedStory.id, latestVisit: {} },
			]);
			let preferencesHandler: (() => Promise<void> | void) | undefined;
			vi.mocked(registerPreferencesUpdateHandler).mockImplementation((_ctx, handler) => {
				preferencesHandler = handler;
			});
			const ctx = { onInvalidated: vi.fn() } as unknown as ContentScriptContext;

			await hideReadStories(ctx, document, storyData);

			const titleLink =
				visitedStory.storyRow.querySelector<HTMLAnchorElement>('span.titleline > a');
			const checkbox = document.querySelector<HTMLInputElement>('#oj-hide-read-stories');
			expect(titleLink?.style.textDecoration).toBe('line-through');
			expect(checkbox?.parentElement?.textContent).toBe('Strikethrough read stories');

			currentVisibility = READ_STORIES_VISIBILITY.DIM;
			if (!preferencesHandler) {
				throw new Error('Expected preferences update handler to be registered');
			}
			await preferencesHandler();

			expect(titleLink?.style.textDecoration).toBe('');
			expect(titleLink?.style.opacity).toBe('0.45');
			expect(checkbox?.parentElement?.textContent).toBe('Dim read stories');
		});

		it('keeps the hide read stories feature enabled when the page checkbox option is hidden', async () => {
			const currentVisibility: ReadStoriesVisibilityPreference = READ_STORIES_VISIBILITY.HIDE;
			let showHiddenStoriesOption = true;
			vi.mocked(getReadStoriesVisibilityPreference).mockImplementation(
				async () => currentVisibility
			);
			vi.mocked(getShowHiddenStoriesOptionPreference).mockImplementation(
				async () => showHiddenStoriesOption
			);

			const storyData = createStoryData();
			const [visitedStory] = storyData.hnStories;
			assert.isDefined(visitedStory);
			mockGetVisitsForHideReadStories.mockResolvedValue([
				{ id: visitedStory.id, latestVisit: {} },
			]);
			let preferencesHandler: (() => Promise<void> | void) | undefined;
			vi.mocked(registerPreferencesUpdateHandler).mockImplementation((_ctx, handler) => {
				preferencesHandler = handler;
			});
			const ctx = { onInvalidated: vi.fn() } as unknown as ContentScriptContext;

			await hideReadStories(ctx, document, storyData);

			const initialCheckbox =
				document.querySelector<HTMLInputElement>('#oj-hide-read-stories');
			expect(initialCheckbox?.checked).toBe(false);
			expect(visitedStory.storyRow.style.display).toBe('');

			showHiddenStoriesOption = false;
			if (!preferencesHandler) {
				throw new Error('Expected preferences update handler to be registered');
			}
			await preferencesHandler();

			expect(document.querySelector('#oj-hide-read-stories')).toBeNull();
			expect(visitedStory.storyRow.style.display).toBe('none');
			expect(await lStorage.getItem<StorageState>('oj_hide_read_stories')).toEqual({
				checkbox: true,
			});

			showHiddenStoriesOption = true;
			await preferencesHandler();

			const restoredCheckbox =
				document.querySelector<HTMLInputElement>('#oj-hide-read-stories');
			expect(restoredCheckbox?.checked).toBe(true);
			expect(visitedStory.storyRow.style.display).toBe('none');
		});

		it.each([
			{
				assertion: (story: HNStory, titleLink: HTMLAnchorElement | null) => {
					expect(story.storyRow.style.display).toBe('none');
					expect(titleLink?.style.textDecoration).toBe('');
					expect(titleLink?.style.opacity).toBe('');
				},
				name: 'hides visited stories once when visibility is hide',
				visibility: READ_STORIES_VISIBILITY.HIDE,
			},
			{
				assertion: (story: HNStory, titleLink: HTMLAnchorElement | null) => {
					expect(story.storyRow.style.display).toBe('');
					expect(titleLink?.style.textDecoration).toBe('line-through');
				},
				name: 'strikes through visited stories once when visibility is strikethrough',
				visibility: READ_STORIES_VISIBILITY.STRIKETHROUGH,
			},
			{
				assertion: (story: HNStory, titleLink: HTMLAnchorElement | null) => {
					expect(story.storyRow.style.display).toBe('');
					expect(titleLink?.style.opacity).toBe('0.45');
				},
				name: 'dims visited stories once when visibility is dim',
				visibility: READ_STORIES_VISIBILITY.DIM,
			},
		])('$name', async ({ visibility, assertion }) => {
			const storyData = createStoryData();
			const [visitedStory] = storyData.hnStories;
			assert.isDefined(visitedStory);
			mockGetVisitsForHideReadStories.mockResolvedValue([
				{ id: visitedStory.id, latestVisit: {} },
			]);
			vi.mocked(getReadStoriesVisibilityPreference).mockResolvedValue(visibility);

			await hideReadStoriesOnce(storyData);

			const titleLink =
				visitedStory.storyRow.querySelector<HTMLAnchorElement>('span.titleline > a');
			assertion(visitedStory, titleLink);
		});
	});

	describe('localStorage integration', () => {
		const STORAGE_KEY = 'oj_hide_read_stories';

		it('should initialize localStorage if not set', async () => {
			const container = document.createElement('div');
			const bigbox = document.createElement('div');
			bigbox.id = 'bigbox';
			container.appendChild(bigbox);

			await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			const stored = await lStorage.getItem<StorageState>(STORAGE_KEY);
			expect(stored).toEqual({ checkbox: false });
		});

		it('should restore checkbox state from localStorage', async () => {
			await lStorage.setItem(STORAGE_KEY, { checkbox: true });

			const container = document.createElement('div');
			const bigbox = document.createElement('div');
			bigbox.id = 'bigbox';
			container.appendChild(bigbox);

			const checkbox = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			expect(checkbox?.checked).toBe(true);
		});

		it('should handle missing checkbox property in stored state', async () => {
			await lStorage.setItem(STORAGE_KEY, {});

			const container = document.createElement('div');
			const bigbox = document.createElement('div');
			bigbox.id = 'bigbox';
			container.appendChild(bigbox);

			const checkbox = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			expect(checkbox?.checked).toBe(false);
		});

		it('should return null if bigbox has no parent', async () => {
			const bigbox = document.createElement('div');
			const result = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			expect(result).toBeNull();
		});

		it('should return null when the show hidden stories option preference is disabled', async () => {
			vi.mocked(getShowHiddenStoriesOptionPreference).mockResolvedValueOnce(false);
			const container = document.createElement('div');
			const bigbox = document.createElement('div');
			bigbox.id = 'bigbox';
			container.appendChild(bigbox);

			const result = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			expect(result).toBeNull();
			expect(container.querySelector('#oj-hide-read-stories')).toBeNull();
		});

		it('should still create the checkbox when read stories visibility is hide', async () => {
			vi.mocked(getReadStoriesVisibilityPreference).mockResolvedValueOnce(
				READ_STORIES_VISIBILITY.HIDE
			);
			const container = document.createElement('div');
			const bigbox = document.createElement('div');
			bigbox.id = 'bigbox';
			container.appendChild(bigbox);

			const result = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);

			expect(result).not.toBeNull();
		});
	});

	describe('createReadStoriesService', () => {
		const mockGetVisits = vi.fn();

		beforeEach(() => {
			browser.history.getVisits = mockGetVisits;
			mockGetVisits.mockClear();
		});

		it('should fetch visit history for each story', async () => {
			const storyRow1 = document.createElement('tr');
			storyRow1.id = '12345678';
			document.body.appendChild(storyRow1);

			const storyRow2 = document.createElement('tr');
			storyRow2.id = '87654321';
			document.body.appendChild(storyRow2);

			const story1 = new HNStory(storyRow1);
			story1.title = 'Test Story';
			story1.url = 'https://example.com/test';
			story1.points = 42;
			story1.author = 'testuser';
			story1.postedDate = '2024-01-19T12:00:00';
			story1.commentsCount = 15;

			const story2 = new HNStory(storyRow2);
			story2.title = 'Another Story';
			story2.url = 'https://example.com/another';
			story2.points = 123;
			story2.author = 'anotheruser';
			story2.postedDate = '2024-01-19T10:00:00';
			story2.commentsCount = 42;

			const stories = [
				{ id: story1.id, url: story1.url },
				{ id: story2.id, url: story2.url },
			];

			mockGetVisits.mockResolvedValueOnce([{ transition: 'link', visitTime: 1_234_567_890 }]);
			mockGetVisits.mockResolvedValueOnce([]);

			await service.getVisits(stories);

			expect(mockGetVisits).toHaveBeenCalledTimes(2);
			expect(mockGetVisits).toHaveBeenCalledWith({
				url: 'https://example.com/test',
			});
			expect(mockGetVisits).toHaveBeenCalledWith({
				url: 'https://example.com/another',
			});

			document.body.removeChild(storyRow1);
			document.body.removeChild(storyRow2);
		});

		it('should return stories with visit information', async () => {
			const storyRow = document.createElement('tr');
			storyRow.id = '12345678';
			document.body.appendChild(storyRow);

			const story = new HNStory(storyRow);
			story.title = 'Visited Story';
			story.url = 'https://example.com/visited';
			story.points = 42;
			story.author = 'testuser';
			story.postedDate = '2024-01-19T12:00:00';
			story.commentsCount = 15;

			const stories = [{ id: story.id, url: story.url }];

			const visitData = { transition: 'link', visitTime: 1_234_567_890 };
			mockGetVisits.mockResolvedValueOnce([visitData]);

			const result = await service.getVisits(stories);

			expect(result).toHaveLength(1);
			if (!result) {
				throw new Error('expected result to be defined');
			}
			expect(getRequiredItem(result, 0).id).toBe('12345678');
			expect(getRequiredItem(result, 0).latestVisit).toEqual(visitData);

			document.body.removeChild(storyRow);
		});

		it('should return story without visit if no history exists', async () => {
			const storyRow = document.createElement('tr');
			storyRow.id = '87654321';
			document.body.appendChild(storyRow);

			const story = new HNStory(storyRow);
			story.title = 'Unvisited Story';
			story.url = 'https://example.com/unvisited';
			story.points = 123;
			story.author = 'anotheruser';
			story.postedDate = '2024-01-19T10:00:00';
			story.commentsCount = 42;

			const stories = [{ id: story.id, url: story.url }];

			mockGetVisits.mockResolvedValueOnce([]);

			const result = await service.getVisits(stories);

			expect(result).toHaveLength(1);
			if (!result) {
				throw new Error('expected result to be defined');
			}
			expect(getRequiredItem(result, 0).id).toBe('87654321');
			expect(getRequiredItem(result, 0).latestVisit).toBeUndefined();

			document.body.removeChild(storyRow);
		});

		it('should handle multiple stories with mixed visit history', async () => {
			const storyRow1 = document.createElement('tr');
			storyRow1.id = '1';
			document.body.appendChild(storyRow1);

			const storyRow2 = document.createElement('tr');
			storyRow2.id = '2';
			document.body.appendChild(storyRow2);

			const storyRow3 = document.createElement('tr');
			storyRow3.id = '3';
			document.body.appendChild(storyRow3);

			const story1 = new HNStory(storyRow1);
			story1.url = 'https://example.com/1';

			const story2 = new HNStory(storyRow2);
			story2.url = 'https://example.com/2';

			const story3 = new HNStory(storyRow3);
			story3.url = 'https://example.com/3';

			const stories = [
				{ id: story1.id, url: story1.url },
				{ id: story2.id, url: story2.url },
				{ id: story3.id, url: story3.url },
			];

			const visit1 = { transition: 'link', visitTime: 1000 };
			const visit3 = { transition: 'typed', visitTime: 3000 };

			mockGetVisits.mockResolvedValueOnce([visit1]);
			mockGetVisits.mockResolvedValueOnce([]);
			mockGetVisits.mockResolvedValueOnce([visit3]);

			const result = await service.getVisits(stories);

			expect(result).toHaveLength(3);
			if (!result) {
				throw new Error('expected result to be defined');
			}
			expect(getRequiredItem(result, 0).id).toBe('1');
			expect(getRequiredItem(result, 0).latestVisit).toEqual(visit1);
			expect(getRequiredItem(result, 1).id).toBe('2');
			expect(getRequiredItem(result, 1).latestVisit).toBeUndefined();
			expect(getRequiredItem(result, 2).id).toBe('3');
			expect(getRequiredItem(result, 2).latestVisit).toEqual(visit3);

			document.body.removeChild(storyRow1);
			document.body.removeChild(storyRow2);
			document.body.removeChild(storyRow3);
		});
	});

	describe('checkbox setup', () => {
		it('inserts the checkbox before the live Hacker News bigbox row', async () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);

			const bigbox = div.querySelector<HTMLTableRowElement>('tr#bigbox');
			if (!bigbox) {
				throw new Error('Expected the live Hacker News bigbox row');
			}

			const checkbox = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);
			const checkboxRow = checkbox?.closest('tr');

			expect(checkboxRow?.parentElement).toBe(bigbox.parentElement);
			expect(checkboxRow?.nextElementSibling).toBe(bigbox);
		});

		it('hides visited stories in the live Hacker News bigbox structure', async () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);
			await lStorage.setItem<StorageState>('oj_hide_read_stories', { checkbox: true });

			const bigbox = div.querySelector<HTMLTableRowElement>('tr#bigbox');
			const storyRow = div.querySelector<HTMLTableRowElement>('tr#story1');
			if (!(bigbox && storyRow)) {
				throw new Error('Expected the live Hacker News story markup');
			}

			const storyData = new StoryData(bigbox, [storyRow]);
			mockGetVisitsForHideReadStories.mockResolvedValue([{ id: 'story1', latestVisit: {} }]);
			const ctx = { onInvalidated: vi.fn() } as unknown as ContentScriptContext;

			await hideReadStories(ctx, document, storyData);

			expect(storyRow.style.display).toBe('none');
		});

		it('should create checkbox on valid page', async () => {
			Object.defineProperty(window, 'location', {
				configurable: true,
				value: {
					pathname: '/flagged',
					search: '',
				},
				writable: true,
			});

			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);

			const bigbox = document.querySelector<HTMLElement>('#bigbox');
			if (!bigbox) {
				expect(bigbox).not.toBeNull();
				return;
			}

			const checkbox = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);
			expect(checkbox).not.toBeNull();
			expect(checkbox?.id).toBe('oj-hide-read-stories');

			document.body.removeChild(div);
		});
	});

	describe('fixture validation', () => {
		it('should have valid homepage HTML fixture', () => {
			expect(homepageHtml).toBeTruthy();
			expect(STORY_LIST_HTML_REGEX.test(homepageHtml)).toBe(true);
		});

		it('should contain story rows in fixture', () => {
			const div = document.createElement('div');
			div.innerHTML = homepageHtml;

			const storyRows = div.querySelectorAll('.athing');
			expect(storyRows.length).toBeGreaterThan(0);
		});

		it('should have stories with proper IDs in fixture', () => {
			const div = document.createElement('div');
			div.innerHTML = homepageHtml;
			document.body.appendChild(div);

			const firstStory = document.querySelector('[id="12345678"]');
			expect(firstStory).not.toBeNull();

			document.body.removeChild(div);
		});
	});

	describe('stories-with-bigbox fixture', () => {
		it('should have bigbox element', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;

			const bigbox = div.querySelector('#bigbox');
			expect(bigbox).not.toBeNull();
		});

		it('should match the live Hacker News bigbox row structure', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;

			const bigbox = div.querySelector<HTMLTableRowElement>('tr#bigbox');
			expect(bigbox).not.toBeNull();
			expect(bigbox?.querySelector('table.itemlist')).not.toBeNull();
		});

		it('should have exactly 3 stories', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;

			const storyRows = div.querySelectorAll('.athing');
			expect(storyRows.length).toBe(3);
		});

		it('should have stories with expected IDs', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);

			const story1 = document.querySelector('#story1');
			const story2 = document.querySelector('#story2');
			const story3 = document.querySelector('#story3');

			expect(story1).not.toBeNull();
			expect(story2).not.toBeNull();
			expect(story3).not.toBeNull();

			document.body.removeChild(div);
		});

		it('should allow hiding specific stories from fixture', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);

			const story1El = document.querySelector<HTMLElement>('#story1');
			const story2El = document.querySelector<HTMLElement>('#story2');
			const story3El = document.querySelector<HTMLElement>('#story3');

			expect(story1El?.style.display).toBe('');
			expect(story2El?.style.display).toBe('');

			const story1 = new HNStory(story1El as HTMLElement);
			const story3 = new HNStory(story3El as HTMLElement);

			hideStories([story1, story3]);

			expect(story1El?.style.display).toBe('none');
			expect(story2El?.style.display).toBe('');

			document.body.removeChild(div);
		});

		it('should have bigbox with parent for checkbox insertion', () => {
			const div = document.createElement('div');
			div.innerHTML = storiesWithBigboxHtml;
			document.body.appendChild(div);

			const bigbox = document.querySelector('#bigbox');
			expect(bigbox).not.toBeNull();
			expect(bigbox?.parentElement).not.toBeNull();

			document.body.removeChild(div);
		});
	});

	describe('empty-page fixture', () => {
		it('should have bigbox element', () => {
			const div = document.createElement('div');
			div.innerHTML = emptyPageHtml;

			const bigbox = div.querySelector('#bigbox');
			expect(bigbox).not.toBeNull();
		});

		it('should have itemlist but no stories', () => {
			const div = document.createElement('div');
			div.innerHTML = emptyPageHtml;

			const itemlist = div.querySelector('.itemlist');
			expect(itemlist).not.toBeNull();

			const storyRows = div.querySelectorAll('.athing');
			expect(storyRows.length).toBe(0);
		});

		it('should handle empty page gracefully', () => {
			const div = document.createElement('div');
			div.innerHTML = emptyPageHtml;
			document.body.appendChild(div);

			expect(() => {
				hideStories([]);
			}).not.toThrow();

			document.body.removeChild(div);
		});

		it('should have valid structure for setupCheckbox', async () => {
			const div = document.createElement('div');
			div.innerHTML = emptyPageHtml;
			document.body.appendChild(div);

			const bigbox = document.querySelector<HTMLElement>('#bigbox');
			expect(bigbox).not.toBeNull();
			expect(bigbox?.parentElement).not.toBeNull();
			if (!bigbox) {
				throw new Error('Expected bigbox to exist');
			}

			const checkbox = await setupCheckbox(bigbox, document, READ_STORIES_VISIBILITY.HIDE);
			expect(checkbox).not.toBeNull();
			expect(checkbox?.id).toBe('oj-hide-read-stories');

			document.body.removeChild(div);
		});
	});
});
