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

	// Remove trailing whitespace like PostCSS does
	const trimmedTokens = tokenize({ css: result });

	while (trimmedTokens.length > 0) {
		const last = trimmedTokens[trimmedTokens.length - 1];

		if (last && isTokenWhitespace(last)) {
			trimmedTokens.pop();
		} else {
			break;
		}
	}

	return trimmedTokens.map((token) => token[1]).join('');
}
