import { ConfigurationError } from './errors.mjs';
import { isPlainObject } from './validateTypes.mjs';

const supportedOptions = new Set([
	'braceExpansion',
	'caseSensitiveMatch',
	'dot',
	'extglob',
	'followSymbolicLinks',
	'ignore',
]);

/**
 * Validate the `globbyOptions` linter option. Only a subset of globby's options
 * is supported, and any other option throws rather than being silently ignored.
 *
 * @param {unknown} globbyOptions
 * @returns {void}
 */
export default function validateGlobbyOptions(globbyOptions) {
	if (globbyOptions === undefined) return;

	if (!isPlainObject(globbyOptions)) {
		throw new ConfigurationError(
			`The "globbyOptions" option must be an object, but received ${typeof globbyOptions}.`,
		);
	}

	for (const key of Object.keys(globbyOptions)) {
		if (!supportedOptions.has(key)) {
			throw new ConfigurationError(
				`The "globbyOptions" option does not support "${key}". Supported options: ${[...supportedOptions].join(', ')}.`,
			);
		}
	}
}
