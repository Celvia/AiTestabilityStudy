/** @import { Rule } from 'postcss' */

import cleanRaws from './cleanRaws.mjs';

/**
 * @param {Rule} ruleNode
 * @param {string} selector
 * @returns {Rule} The rule that was passed in.
 */
export default function setRuleSelector(ruleNode, selector) {
	const rawSelector = ruleNode.raws.selector;

	if (rawSelector) {
		rawSelector.raw = rawSelector.value = selector;
	}

	ruleNode.selector = selector;

	cleanRaws(ruleNode.raws);

	return ruleNode;
}
