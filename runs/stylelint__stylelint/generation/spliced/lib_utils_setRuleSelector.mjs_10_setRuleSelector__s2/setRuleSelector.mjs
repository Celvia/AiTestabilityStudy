/** @import { Rule } from 'postcss' */

import cleanRaws from './cleanRaws.mjs';

/**
 * @param {Rule} ruleNode
 * @param {string} selector
 * @returns {Rule} The rule that was passed in.
 */
export default function setRuleSelector(ruleNode, selector) {
	const rule = ruleNode;

	if (rule.raws.selector) {
		rule.raws.selector.raw = selector;
		rule.raws.selector.value = selector;
	}

	rule.selector = selector;

	return rule;
}
