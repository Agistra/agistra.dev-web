// The AI tools the /install page supports, one tab each. Adding a tool is one
// new entry here; the page and its tests read this list and need no code change.
//
// Fields:
//   id        short slug; the address fragment (/install#codex) and the tab id
//   name      what the tab says
//   testedAs  the tool id used in tested-setups.json, so the tab can say "tested"
//   steps     what to do before pasting the prompt; { text, command? } and a
//             command gets its own copy button
//   notes     plain lines shown under the prompt; { text, code? }
// The install prompt itself is not here: it lives in install-prompt.mjs and the
// page shows the same text in every tab.

/**
 * @typedef {{ text: string, command?: string, code?: string }} InstallLine
 * @typedef {{ id: string, name: string, testedAs: string, steps: InstallLine[], notes?: InstallLine[] }} InstallTool
 * @typedef {{ id: string, name: string, steps: InstallLine[], notes: InstallLine[], tested: boolean }} InstallTab
 */

/** @type {InstallTool[]} */
export const INSTALL_TOOLS = [
	{
		id: 'claude-code',
		name: 'Claude Code',
		testedAs: 'claude-code',
		steps: [
			{ text: 'Open a terminal in an empty folder.' },
			{ text: 'Start Claude Code:', command: 'claude' },
		],
		notes: [{ text: 'Claude Code asks before it runs a command. Read each request before you approve it.' }],
	},
	{
		id: 'codex',
		name: 'Codex',
		testedAs: 'codex',
		steps: [
			{ text: 'Open a terminal in an empty folder.' },
			{
				text: 'Start Codex with this command:',
				command:
					'codex --sandbox workspace-write --ask-for-approval on-request -c sandbox_workspace_write.network_access=true',
			},
		],
		notes: [
			{
				text: 'In workspace-write the network is off unless sandbox_workspace_write.network_access is true, and approving a command does not turn it on. With the setting, Codex stays limited to the folder and still asks before risky commands, but those commands can use the network. The same command works on macOS, Linux and Windows. Read each command before you approve it.',
			},
			{
				text: 'On Windows, in PowerShell, write npm.cmd instead of npm, for example npm.cmd run doctor, because script running is often disabled.',
			},
			{
				text: 'On a test machine only, this command removes the sandbox restrictions, so the agent can use the network. Warning: it can also read, change or delete files outside the folder with your account’s permissions.',
				code: 'codex --sandbox danger-full-access',
			},
		],
	},
];

/**
 * True when a passing tested setup for this tab's tool is listed. `rows` come from loadTestedSetups().
 * @param {{ testedAs: string }} tool
 * @param {{ tool: string }[]} rows
 */
export function isToolTested(tool, rows) {
	return rows.some((row) => row.tool === tool.testedAs);
}

/**
 * The tab list the page renders: the data plus each tab's tested flag. Pure; no I/O.
 * @param {InstallTool[]} tools
 * @param {{ tool: string }[]} rows
 * @returns {InstallTab[]}
 */
export function buildInstallTabs(tools, rows) {
	return tools.map((tool) => ({
		id: tool.id,
		name: tool.name,
		steps: tool.steps,
		notes: tool.notes ?? [],
		tested: isToolTested(tool, rows),
	}));
}

/**
 * The tab id named by an address fragment such as "#codex", or null when it names no tab.
 * @param {string | undefined} hash
 * @param {string[]} ids
 */
export function tabIdFromHash(hash, ids) {
	const id = decodeURIComponent((hash ?? '').replace(/^#/, ''));
	return ids.includes(id) ? id : null;
}

/**
 * The tab to focus for a key, or null when the key does nothing. Arrow keys wrap.
 * @param {string} key
 * @param {number} current
 * @param {number} count
 */
export function nextTabIndex(key, current, count) {
	switch (key) {
		case 'ArrowRight':
			return (current + 1) % count;
		case 'ArrowLeft':
			return (current - 1 + count) % count;
		case 'Home':
			return 0;
		case 'End':
			return count - 1;
		default:
			return null;
	}
}
