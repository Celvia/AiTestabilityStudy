/** @import { Root, Node } from 'postcss' */

/** @type {WeakMap<Root, Set<string>>} */
const cache = new WeakMap();

/**
 * Check whether a root is embedded in some reference roots.
 *
 * @param {Root} root
 * @param {Root[]} referenceRoots
 * @returns {boolean}
 */
export default function isRootEmbeddedInSomeReferenceRoots(root, referenceRoots) {
	const file = getFile(root);

	if (!file) return false;

	for (const referenceRoot of referenceRoots) {
		let files = cache.get(referenceRoot);

		if (!files) {
			files = new Set();

			referenceRoot.walk((node) => {
				const nodeFile = getFile(node);

				if (nodeFile) files.add(nodeFile);
			});

			const rootFile = getFile(referenceRoot);

			if (rootFile) files.add(rootFile);

			cache.set(referenceRoot, files);
		}

		if (files.has(file)) return true;
	}

	return false;
}

/**
 * @param {Node} node
 * @returns {string | undefined}
 */
function getFile(node) {
	return node.source?.input.file;
}
