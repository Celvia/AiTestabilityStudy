import { isFunctionNode, parseListOfComponentValues, walk } from '@csstools/css-parser-algorithms';
import { definitionSyntax } from 'css-tree';
import { tokenize } from '@csstools/css-tokenizer';

import { isRegExp, isString } from '../../utils/validateTypes.mjs';
import { declarationValueIndex } from '../../utils/nodeFieldIndices.mjs';
import isCustomFunction from '../../utils/isCustomFunction.mjs';
import isStandardSyntaxValue from '../../utils/isStandardSyntaxValue.mjs';
import optionsMatches from '../../utils/optionsMatches.mjs';
import report from '../../utils/report.mjs';
import ruleMessages from '../../utils/ruleMessages.mjs';
import validateOptions from '../../utils/validateOptions.mjs';
import vendor from '../../utils/vendor.mjs';

const ruleName = 'function-no-unknown';

const messages = ruleMessages(ruleName, {
	rejected: (name) => `Unknown function "${name}"`,
});

const meta = {
	url: 'https://stylelint.io/user-guide/rules/function-no-unknown',
};

/** @import { Lexer, SyntaxDescriptor } from 'css-tree' */

/** @type {WeakMap<Lexer, ReadonlySet<string>>} */
const knownFunctionsByLexer = new WeakMap();

/** @type {import('stylelint').CoreRules[typeof ruleName]} */
const rule = (primary, secondaryOptions) => {
	return (root, result) => {
		const validOptions = validateOptions(
			result,
			ruleName,
			{ actual: primary },
			{
				actual: secondaryOptions,
				possible: {
					ignoreFunctions: [isString, isRegExp],
				},
				optional: true,
			},
		);

		if (!validOptions) {
			return;
		}

		const knownFunctions = getKnownFunctions(/** @type {Lexer} */ (result.stylelint.lexer));

		root.walkDecls((decl) => {
			const { value } = decl;

			if (!value.includes('(')) return;

			if (!isStandardSyntaxValue(value)) return;

			walk(parseListOfComponentValues(tokenize({ css: value })), ({ node }) => {
				if (!isFunctionNode(node)) return;

				const name = node.getName();

				if (isCustomFunction(name)) return;

				if (optionsMatches(secondaryOptions, 'ignoreFunctions', name)) return;

				if (vendor.prefix(name) || knownFunctions.has(name.toLowerCase())) return;

				const declIndex = declarationValueIndex(decl);
				const index = declIndex + node.name[2];
				const endIndex = declIndex + node.name[3];

				report({
					message: messages.rejected,
					messageArgs: [name],
					node: decl,
					index,
					endIndex,
					result,
					ruleName,
				});
			});
		});
	};
};

/**
 * Collect the lowercased names of the functions the lexer's syntax defines.
 *
 * @param {Lexer} lexer
 * @returns {ReadonlySet<string>}
 */
function getKnownFunctions(lexer) {
	const cached = knownFunctionsByLexer.get(lexer);

	if (cached) return cached;

	/** @type {Set<string>} */
	const known = new Set();

	// Functions used inside property syntaxes
	for (const name of Object.keys(lexer.properties)) {
		for (const fn of getFunctionNames(lexer.getProperty(name))) known.add(fn);
	}

	// Functions used inside named types
	for (const name of Object.keys(lexer.types)) {
		for (const fn of getFunctionNames(lexer.getType(name))) known.add(fn);
	}

	// Functions used inside at-rule descriptors
	for (const atRuleName of Object.keys(lexer.atrules)) {
		const atRule = lexer.getAtrule(atRuleName);

		if (!atRule || !atRule.descriptors) continue;

		for (const descriptor of Object.values(atRule.descriptors)) {
			for (const fn of getFunctionNames(descriptor)) known.add(fn);
		}
	}

	knownFunctionsByLexer.set(lexer, known);

	return known;
}

/**
 * @param {SyntaxDescriptor | null} descriptor
 * @returns {string[]}
 */
function getFunctionNames(descriptor) {
	if (!descriptor?.syntax) return [];

	/** @type {string[]} */
	const names = [];

	definitionSyntax.walk(descriptor.syntax, (node) => {
		if (node.type === 'Function') names.push(node.name.toLowerCase());
	});

	return names;
}

rule.ruleName = ruleName;
rule.messages = messages;
rule.meta = meta;
export default rule;
