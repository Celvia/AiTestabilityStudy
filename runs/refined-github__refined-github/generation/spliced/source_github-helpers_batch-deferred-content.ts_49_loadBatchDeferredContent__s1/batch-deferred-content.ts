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
	const url = element.getAttribute('data-url');
	const inputs = $$('input[data-batch-deferred-content-input], input[type="hidden"]', element);
	const csrf = $optional('input[data-csrf]', element);

	// Set up deferred details content for any details elements inside
	for (const details of $$('details[data-deferred-details-content-url]', element)) {
		setupDeferredDetailsContent(details);
	}

	if (!url) {
		return;
	}

	element.removeAttribute('data-url');

	const body = new FormData();
	for (const input of inputs) {
		const name = input.getAttribute('name');
		if (name && input !== csrf) {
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
		credentials: 'same-origin',
	});

	if (!response.ok) {
		return;
	}

	const dom = domify(await response.text());
	if (!element.isConnected) {
		return;
	}

	for (const details of $$('details[data-deferred-details-content-url]', dom)) {
		setupDeferredDetailsContent(details);
	}

	element.replaceChildren(dom);
}

const loadBatchDeferredContentAction: Action = (element) => {
	void loadBatchDeferredContent(element);
};

export default loadBatchDeferredContentAction;
