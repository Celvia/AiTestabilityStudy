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

	if ('NO_HYPERLINKS' in env) return false;

	if ('FORCE_HYPERLINK' in env) {
		return env.FORCE_HYPERLINK.length === 0 || Number.parseInt(env.FORCE_HYPERLINK, 10) !== 0;
	}

	if (env.CI || env.NETLIFY) return false;

	if (process.platform === 'win32') return false;

	if (!process.stdout || !process.stdout.isTTY) return false;

	if (env.TEAMCITY_VERSION) return false;

	if (env.TERM === 'dumb') return false;

	if (env.TERM_PROGRAM) {
		const version = (env.TERM_PROGRAM_VERSION || '').split('.');
		const major = Number.parseInt(version[0], 10) || 0;
		const minor = Number.parseInt(version[1], 10) || 0;

		switch (env.TERM_PROGRAM) {
			case 'iTerm.app':
				return major > 3 || (major === 3 && minor >= 1);
			case 'WezTerm':
				return true;
			case 'vscode':
				return major > 1 || (major === 1 && minor >= 72);
			case 'ghostty':
				return true;
			default:
				break;
		}
	}

	if (env.VTE_VERSION) {
		if (env.VTE_VERSION === '0.50.0') return false;

		return Number.parseInt(env.VTE_VERSION, 10) >= 5000;
	}

	if (env.TERM === 'xterm-kitty' || env.KITTY_WINDOW_ID) return true;

	if (env.WT_SESSION) return true;

	return false;
}
