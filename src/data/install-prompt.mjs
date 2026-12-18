// The install prompt shown on /install. This is the ONLY place it lives in the
// site code.
//
// It must change together with the hub's `docs/AI-INSTALL.md` (the prompt block
// in the "The install prompt" section; source in the hub repo at
// pipelines/deploy/assets/AI-INSTALL.md). `install-prompt.pinned.txt` next to
// this file is a committed copy of that block; `npm test` fails if the two
// differ by one character. When the document's prompt changes, update both
// files in the same commit.

export const INSTALL_PROMPT = [
	'Install the Agistra hub for me. Download this file with curl into the folder you are in (on Windows use curl.exe). Check the exit code and final HTTP status with -sSL -o AI-INSTALL.md -w "%{http_code}". Only on exit code 0 and HTTP 200, read the downloaded file in full and follow it exactly. Do not use a web page reader or a summary.',
	'https://raw.githubusercontent.com/Agistra/agistra.dev/main/docs/AI-INSTALL.md',
	"If the connection fails, the sandbox blocks the command, approval is denied or unavailable, or curl cannot connect (non-zero exit), stop and say \"This agent's shell cannot reach GitHub (sandbox or network). Here is the command to run yourself.\" Show the exact curl command with the URL and how to check the exit code and HTTP status. If curl exits 0 but you did not see the HTTP status, run it again with -w before you decide anything. If GitHub answered with a status other than 200, report that status. On any other failure stop and report it.",
	'Ask me before you install anything or leave the folder we chose. Never ask me to paste a secret into the chat.',
].join('\n');

export const INSTALL_DOC_URL =
	'https://raw.githubusercontent.com/Agistra/agistra.dev/main/docs/AI-INSTALL.md';

/**
 * Put the exact prompt on the clipboard.
 * @param {{ writeText: (text: string) => Promise<void> }} clipboard
 * @returns {Promise<boolean>} true when the write succeeded
 */
export async function copyInstallPrompt(clipboard) {
	try {
		await clipboard.writeText(INSTALL_PROMPT);
		return true;
	} catch {
		return false;
	}
}
