import domify from 'doma';
import {$$, $optional} from 'select-dom';
import type {Action} from 'svelte/action';

import fetchDom from '../helpers/fetch-dom.js';

// Replicate `<include-fragment>` behavior to bypass nonce check
async function loadDeferredDetailsContent(details: HTMLDetailsElement): Promise<void> {
	const url = details.getAttribute('data-deferred-details-content-url');
	if (!url) {
		return;
	}

	details.removeAttribute('data-deferred-details-content-url');

	const fragment = $optional([
		'include-fragment',
		'poll-include-fragment',
	], details);
	if (!fragment) {
		return;
	}

	const dom = await fetchDom(url);
	if (!details.isConnected) {
		return;
	}

	fragment.replaceWith(dom);
}

function setupDeferredDetailsContent(details: HTMLDetailsElement): void {
	if (!details.hasAttribute('data-deferred-details-content-url')) {
		return;
	}

	const load = (): void => {
		void loadDeferredDetailsContent(details);
	};

	details.addEventListener('toggle', load, {once: true});

	const summary = $optional('summary', details);
	summary?.addEventListener('mouseenter', load, {once: true});
}

// When "Command Palette" Feature Preview is disabled, SSR is used
// and `<batch-deferred-content>` is not defined, so polyfill it
export async function loadBatchDeferredContent(element: HTMLElement): Promise<void> {
	const isDefined = Boolean(customElements.get('batch-deferred-content'));
	if (isDefined) {
		return;
	}

	const container = element.closest('batch-deferred-content') ?? element;
	if (container.tagName.toLowerCase() === 'batch-deferred-content' && container.hasAttribute('data-url')) {
		// Fall through to polyfill below
	}

	const batchContainers = container.tagName.toLowerCase() === 'batch-deferred-content'
		? [container]
		: $$('batch-deferred-content', element);

	await Promise.all(batchContainers.map(async batch => {
		const url = batch.getAttribute('data-url');
		if (!url) {
			return;
		}

		const inputs = $$('input[data-targets="batch-deferred-content.inputs"]', batch);
		const body = new URLSearchParams();
		for (const input of inputs) {
			const name = input.getAttribute('name');
			if (name) {
				body.append(name, input.value);
			}
		}

		const response = await fetch(url, {
			method: 'POST',
			body,
			headers: {
				'X-Requested-With': 'XMLHttpRequest',
				Accept: 'text/html',
			},
		});
		if (!response.ok) {
			return;
		}

		const dom = domify(await response.text());
		if (!batch.isConnected) {
			return;
		}

		batch.replaceChildren(dom);
		for (const details of $$('details[data-deferred-details-content-url]', batch)) {
			setupDeferredDetailsContent(details);
		}
	}));

	if (element.tagName === 'DETAILS') {
		setupDeferredDetailsContent(element as HTMLDetailsElement);
	}
}

const loadBatchDeferredContentAction: Action = (element) => {
	void loadBatchDeferredContent(element);
};

export default loadBatchDeferredContentAction;
