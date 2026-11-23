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
	const container = element.matches('batch-deferred-content')
		? element
		: $optional('batch-deferred-content', element);

	// Set up deferred details regardless, since they use a nonce-bypassing fetch
	for (const details of $$('details[data-deferred-details-content-url]', element)) {
		setupDeferredDetailsContent(details);
	}

	if (element instanceof HTMLDetailsElement) {
		setupDeferredDetailsContent(element);
	}

	if (isDefined || !container) {
		return;
	}

	const url = container.getAttribute('data-url');
	if (!url) {
		return;
	}

	const inputs = $$('input[data-batch-deferred-content-input], input', container);
	const csrf = $optional('input[data-csrf]', container)?.value;
	const body = new FormData();
	const seen = new Set<string>();
	for (const input of inputs) {
		if (!input.name || seen.has(input.name + input.value)) {
			continue;
		}

		seen.add(input.name + input.value);
		body.append(input.name, input.value);
	}

	const response = await fetch(url, {
		method: 'POST',
		body,
		headers: {
			Accept: 'text/html',
			'X-Requested-With': 'XMLHttpRequest',
			...(csrf ? {'Scoped-CSRF-Token': csrf} : {}),
		},
		credentials: 'same-origin',
	});
	if (!response.ok) {
		return;
	}

	const dom = domify(await response.text());
	if (!container.isConnected) {
		return;
	}

	container.replaceChildren(dom);
}

const loadBatchDeferredContentAction: Action = (element) => {
	void loadBatchDeferredContent(element);
};

export default loadBatchDeferredContentAction;
