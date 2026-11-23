import process from 'node:process';

// ANSI escapes
const OSC = '\u001B]';
const BEL = '\u0007';

/**
 * @see https://gist.github.com/egmontkob/eb114294efbcd5adb1944c9f3cb5feda
 *
 * @param {string} text
 * @param {string} url
 * @returns {string}
 */
export default function terminalLink(text, url) {
	if (isHyperlinkSupported()) {
		return `${OSC}8;;${url}${BEL}${text}${OSC}8;;${BEL}`;
	}

	return text;
}

/**
 * @returns {boolean}
 */
function isHyperlinkSupported() {
	const env = process.env;

	if ('NETLIFY' in env) return true;

	if ('CI' in env || 'TEAMCITY_VERSION' in env) return false;

	if (env.FORCE_HYPERLINK) {
		return env.FORCE_HYPERLINK.length === 0 || Number.parseInt(env.FORCE_HYPERLINK, 10) !== 0;
	}

	if ('NO_COLOR' in env || 'NODE_DISABLE_COLORS' in env) return false;

	if (env.TERM === 'dumb') return false;

	if (!process.stdout || !process.stdout.isTTY) return false;

	if (process.platform === 'win32') return false;

	if (env.TERM_PROGRAM) {
		const version = (env.TERM_PROGRAM_VERSION || '').split('.');

		switch (env.TERM_PROGRAM) {
			case 'iTerm.app': {
				const major = Number.parseInt(version[0], 10);
				const minor = Number.parseInt(version[1], 10);

				return major > 3 || (major === 3 && minor >= 1);
			}

			case 'WezTerm': {
				return Number.parseInt(version[0], 10) >= 20200620;
			}

			case 'vscode': {
				const major = Number.parseInt(version[0], 10);
				const minor = Number.parseInt(version[1], 10);

				return major > 1 || (major === 1 && minor >= 72);
			}

			default:
				break;
		}
	}

	if (env.VTE_VERSION) {
		if (env.VTE_VERSION === '0.50.0') return false;

		const version = env.VTE_VERSION;
		const major = Number.parseInt(version.slice(0, version.length - 2) || '0', 10);
		const minor = Number.parseInt(version.slice(-2), 10);

		return major > 0 || minor >= 50;
	}

	if (env.TERM === 'xterm-kitty' || 'KITTY_WINDOW_ID' in env) return true;

	return false;
}
