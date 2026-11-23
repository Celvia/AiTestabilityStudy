import { atRuleRegexes, descriptorRegexes } from './regexes.mjs';
import getCustomPropertyNames from './getCustomPropertyNames.mjs';
import getDeclarationValue from './getDeclarationValue.mjs';
import getOrInsertComputed from './getOrInsertComputed.mjs';
import { isAtRule } from './typeGuards.mjs';
import isCustomProperty from './isCustomProperty.mjs';

/** @import { Declaration } from 'postcss' */

/**
 * Collect the values of each custom property in the given roots, in source order, including
 * the initial values of custom properties defined using `@property`
 *
 * @param {import('postcss').Root[]} roots
 * @returns {Map<string, string[]>}
 */
export default function getCustomPropertyValues(roots) {
	/** @type {Map<string, string[]>} */
	const values = new Map();

	for (const root of roots) {
		root.walkDecls((decl) => {
			if (isCustomProperty(decl.prop)) {
				const list = getOrInsertComputed(values, decl.prop, () => []);

				list.push(getDeclarationValue(decl));

				return;
			}

			if (isInitialValueDescriptor(decl)) {
				const name = decl.parent.params.trim();

				if (!isCustomProperty(name)) return;

				const list = getOrInsertComputed(values, name, () => []);

				list.push(getDeclarationValue(decl));
			}
		});
	}

	return values;
}

/**
 * @param {Declaration} decl
 * @returns {decl is Declaration & { parent: import('postcss').AtRule }}
 */
function isInitialValueDescriptor(decl) {
	return (
		isAtRule(decl.parent) &&
		atRuleRegexes.propertyName.test(decl.parent.name) &&
		descriptorRegexes.initialValueName.test(decl.prop)
	);
}
