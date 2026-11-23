import getStringWidth, { getGraphemeWidth, segmentGraphemes } from '../utils/getStringWidth.mjs';

/** Characters after which a word wider than the available width may break. */
const BREAK_CHARACTERS = new Set(['\\', '/', '_', '.', ',', ';', '-']);

/**
 * Split a word wider than `width` into the widest head that fits and the rest,
 * preferring to break after the last of the `BREAK_CHARACTERS` in that head.
 * @param {string} word
 * @param {number} width
 * @returns {[string, string]}
 */
function breakWord(word, width) {
	const graphemes = segmentGraphemes(word);
	let used = 0;
	let count = 0;
	let lastBreak = -1;

	for (const grapheme of graphemes) {
		const w = getGraphemeWidth(grapheme);

		if (used + w > width && count > 0) break;

		used += w;
		count++;

		if (BREAK_CHARACTERS.has(grapheme)) lastBreak = count;
	}

	// Always make progress: take at least one grapheme.
	if (count === 0) count = 1;

	// Prefer breaking after a break character, unless the whole word fit (not possible here).
	if (lastBreak > 0 && count < graphemes.length) count = lastBreak;

	return [graphemes.slice(0, count).join(''), graphemes.slice(count).join('')];
}

/**
 * Wrap `text` into lines no wider than `width` terminal columns.
 * Lines break at spaces, and a word wider than `width` breaks within itself.
 * @param {string} text
 * @param {number} width
 * @returns {string[]}
 */
export default function wrapText(text, width) {
	if (getStringWidth(text) <= width) return [text];

	/** @type {string[]} */
	const lines = [];
	let line = '';

	for (const word of text.split(' ')) {
		const candidate = line === '' ? word : `${line} ${word}`;

		if (getStringWidth(candidate) <= width) {
			line = candidate;
			continue;
		}

		if (line !== '') lines.push(line.trimEnd());

		line = word;

		while (getStringWidth(line) > width) {
			const [head, rest] = breakWord(line, width);

			lines.push(head);
			line = rest;
		}
	}

	if (line !== '') lines.push(line.trimEnd());

	return lines;
}
