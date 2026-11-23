import { styleText } from 'node:util';

/**
 * @typedef {Parameters<typeof styleText>[0]} Format
 * @typedef {(format: Format, text: string) => string} StyleText
 */

/**
 * @param {boolean} [color]
 * @returns {StyleText}
 */
export default function createStyleText(color) {
	return (format, text) => {
		if (color === false) return text;

		if (color === true) {
			return styleText(format, text, { validateStream: false });
		}

		return styleText(format, text);
	};
}
