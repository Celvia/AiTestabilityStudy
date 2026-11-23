/**
 * Compute the Levenshtein distance between two strings: the minimum number of
 * single-character insertions, deletions, and substitutions that turn one into
 * the other. Characters are compared as UTF-16 code units.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export default function levenshteinDistance(a, b) {
	if (a === b) return 0;

	const aLen = a.length;
	const bLen = b.length;

	if (aLen === 0) return bLen;

	if (bLen === 0) return aLen;

	let prev = new Array(bLen + 1);
	let curr = new Array(bLen + 1);

	for (let j = 0; j <= bLen; j++) {
		prev[j] = j;
	}

	for (let i = 1; i <= aLen; i++) {
		curr[0] = i;

		const aCode = a.charCodeAt(i - 1);

		for (let j = 1; j <= bLen; j++) {
			const cost = aCode === b.charCodeAt(j - 1) ? 0 : 1;

			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}

		const tmp = prev;

		prev = curr;
		curr = tmp;
	}

	return prev[bLen];
}
