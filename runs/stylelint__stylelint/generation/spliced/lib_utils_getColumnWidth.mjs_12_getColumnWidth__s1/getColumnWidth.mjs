import getStringWidth from './getStringWidth.mjs';

/**
 * Get the terminal columns of the widest `key` cell in `rows`.
 * Cells repeat across rows (severity symbols, rule names, message texts), so each distinct cell is measured once.
 * A column is never narrower than one, so an empty cell still separates its neighbours.
 * @template {string} K
 * @param {Record<K, string>[]} rows
 * @param {K} key
 * @returns {number}
 */
export default function getColumnWidth(rows, key) {
	const widths = new Map();
	let max = 1;

	for (const row of rows) {
		const cell = row[key];

		let width = widths.get(cell);

		if (width === undefined) {
			width = getStringWidth(cell);
			widths.set(cell, width);
		}

		if (width > max) max = width;
	}

	return max;
}
