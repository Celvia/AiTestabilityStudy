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

	// Trim trailing whitespace, as PostCSS does for non-custom properties
	const trailing = tokens.length > 0 ? tokens[tokens.length - 1] : undefined;

	if (trailing && isTokenWhitespace(trailing)) {
		return result.slice(0, result.length - trailing[1].length);
	}

	return result;
}
