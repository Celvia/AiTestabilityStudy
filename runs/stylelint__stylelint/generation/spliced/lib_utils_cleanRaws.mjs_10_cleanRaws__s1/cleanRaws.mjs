import { isTokenComment, isTokenWhitespace, tokenize } from '@csstools/css-tokenizer';

/**
 * Remove comments and insignificant trailing whitespace the way PostCSS does.
 *
 * @param {string} raw
 * @param {boolean} [customProperty]
 * @returns {string}
 */
export default function cleanRaws(raw, customProperty = false) {
	const tokens = tokenize({ css: raw });
	let result = '';

	for (const token of tokens) {
		if (isTokenComment(token)) continue;

		result += token[1];
	}

	if (customProperty) {
		return result;
	}

	// Trim trailing whitespace the way PostCSS does for declaration values / selectors
	let end = tokens.length;

	while (end > 0) {
		const token = tokens[end - 1];

		if (isTokenComment(token) || isTokenWhitespace(token)) {
			end--;
		} else {
			break;
		}
	}

	let trimmed = '';

	for (let i = 0; i < end; i++) {
		const token = tokens[i];

		if (isTokenComment(token)) continue;

		trimmed += token[1];
	}

	return trimmed;
}
