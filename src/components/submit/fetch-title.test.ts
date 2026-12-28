import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentScriptContext } from '#imports';
import type { FetchRemoteService } from '@/services/fetch-remote-service.ts';
import { createClientServices } from '@/services/manager.ts';
import { stripFixtureElements } from '@/test/fixture-html.ts';
import { fetchTitle } from './fetch-title';

vi.mock('@/services/manager.ts', () => ({
	createClientServices: vi.fn(),
}));

const fixtureHtml = stripFixtureElements(
	readFileSync(join(import.meta.dirname, '__fixtures__', 'hn-submit-page.html'), 'utf-8')
);

describe('fetchTitle', () => {
	let mockContext: ContentScriptContext;
	let mockDoc: Document;
	let mockFetchJson: Mock<FetchRemoteService['fetchJson']>;

	beforeEach(() => {
		document.body.innerHTML = fixtureHtml;
		mockDoc = document;
		mockContext = {
			onInvalidated: vi.fn(),
		} as unknown as ContentScriptContext;

		mockFetchJson = vi.fn<FetchRemoteService['fetchJson']>();
		vi.mocked(createClientServices, { partial: true }).mockReturnValue({
			getFetchRemoteService: () => ({
				fetchJson: mockFetchJson as FetchRemoteService['fetchJson'],
				getPageDom: vi.fn<FetchRemoteService['getPageDom']>(),
			}),
		});
	});

	it('should create a fetch title button', () => {
		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const button = urlInput?.parentElement?.querySelector('button');

		expect(button).toBeTruthy();
		expect(button?.textContent).toBe('fetch title');
	});

	it('should prepend https:// to URLs without http', () => {
		mockFetchJson.mockResolvedValue({ title: 'Test Title' });

		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const titleInput = mockDoc.querySelector<HTMLInputElement>('input[name="title"]');
		const button = urlInput?.parentElement?.querySelector('button');

		if (!(urlInput && titleInput && button)) {
			throw new Error('Required elements not found');
		}

		urlInput.value = 'example.com';

		button.click();

		// The URL should have been called with https:// prepended
		expect(mockFetchJson).toHaveBeenCalledWith(
			expect.stringContaining(encodeURIComponent('https://example.com'))
		);
	});

	it('should not modify URLs that already start with http', () => {
		mockFetchJson.mockResolvedValue({ title: 'Test Title' });

		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const button = urlInput?.parentElement?.querySelector('button');

		if (!(urlInput && button)) {
			throw new Error('Required elements not found');
		}

		urlInput.value = 'https://example.com';

		button.click();

		expect(mockFetchJson).toHaveBeenCalledWith(
			expect.stringContaining(encodeURIComponent('https://example.com'))
		);
	});

	it('should return early if URL input is empty', () => {
		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const button = urlInput?.parentElement?.querySelector('button');

		if (!(urlInput && button)) {
			throw new Error('Required elements not found');
		}

		urlInput.value = '';

		button.click();

		expect(mockFetchJson).not.toHaveBeenCalled();
	});

	it('should register cleanup handler with context', () => {
		fetchTitle(mockContext, mockDoc);

		expect(mockContext.onInvalidated).toHaveBeenCalledWith(expect.any(Function));
	});

	it('should show a loading state while fetching the title', async () => {
		let resolveFetch: (value: { title: string }) => void;
		const fetchPromise = new Promise<{ title: string }>((resolve) => {
			resolveFetch = resolve;
		});
		mockFetchJson.mockReturnValue(fetchPromise);

		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const button = urlInput?.parentElement?.querySelector<HTMLButtonElement>('button');
		if (!(urlInput && button)) {
			throw new Error('Required elements not found');
		}

		urlInput.value = 'example.com';
		button.click();

		expect(button.disabled).toBe(true);
		expect(button.textContent).toBe('fetching...');

		// @ts-expect-error promise resolver is initialized synchronously in this test
		resolveFetch({ title: 'Loaded Title' });
		await vi.waitFor(() => {
			expect(button.disabled).toBe(false);
		});
		expect(button.textContent).toBe('fetch title');
	});

	it('should dispatch an input event after populating the fetched title', async () => {
		mockFetchJson.mockResolvedValue({ title: 'Fetched Title' });

		fetchTitle(mockContext, mockDoc);

		const urlInput = mockDoc.querySelector<HTMLInputElement>('input[name="url"]');
		const titleInput = mockDoc.querySelector<HTMLInputElement>('input[name="title"]');
		const button = urlInput?.parentElement?.querySelector<HTMLButtonElement>('button');
		if (!(urlInput && titleInput && button)) {
			throw new Error('Required elements not found');
		}

		const inputListener = vi.fn();
		titleInput.addEventListener('input', inputListener);
		urlInput.value = 'example.com';

		button.click();

		await vi.waitFor(() => {
			expect(titleInput.value).toBe('Fetched Title');
		});
		expect(inputListener).toHaveBeenCalledTimes(1);
	});
});
