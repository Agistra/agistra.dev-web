import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	INSTALL_TOOLS,
	buildInstallTabs,
	isToolTested,
	tabIdFromHash,
	nextTabIndex,
} from '../src/data/install-tools.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const CODEX_COMMAND =
	'codex --sandbox workspace-write --ask-for-approval on-request -c sandbox_workspace_write.network_access=true';

test('Claude Code is the first tab and Codex the second', () => {
	assert.deepEqual(INSTALL_TOOLS.map((t) => t.id).slice(0, 2), ['claude-code', 'codex']);
});

test('tab ids are unique and usable as an address fragment', () => {
	const ids = INSTALL_TOOLS.map((t) => t.id);
	assert.equal(new Set(ids).size, ids.length);
	for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]*$/);
});

test('the Codex tab gives one network command for every system', () => {
	const codex = INSTALL_TOOLS.find((t) => t.id === 'codex');
	const commands = codex.steps.filter((s) => s.command).map((s) => s.command);
	assert.deepEqual(commands, [CODEX_COMMAND]);
	assert.match(codex.notes[0].text, /still asks before risky commands, but those commands can use the network/);
	assert.match(codex.notes[0].text, /macOS, Linux and Windows/);
});

test('the Codex tab does not say the setting fails on Windows, and tells PowerShell users to write npm.cmd', () => {
	const codex = INSTALL_TOOLS.find((t) => t.id === 'codex');
	const all = codex.notes.map((n) => n.text).join(' ') + codex.steps.map((s) => s.text).join(' ');
	assert.equal(/could not reach GitHub/.test(all), false);
	assert.match(all, /npm\.cmd instead of npm.*npm\.cmd run doctor/);
});

test('danger-full-access is offered for a test machine only, with its warning', () => {
	const codex = INSTALL_TOOLS.find((t) => t.id === 'codex');
	const danger = codex.notes.find((n) => n.code === 'codex --sandbox danger-full-access');
	assert.ok(danger);
	assert.match(danger.text, /test machine only/);
	assert.match(danger.text, /Warning/);
	assert.match(danger.text, /outside the folder/);
});

test('the data holds no copy of the install prompt', () => {
	assert.equal(read('src/data/install-tools.mjs').includes('Install the Agistra hub for me'), false);
});

test('a third tool in the data adds a tab with no code change', () => {
	const third = { id: 'tool-three', name: 'Tool Three', testedAs: 'cursor', steps: [{ text: 'Start it.' }], notes: [] };
	const tabs = buildInstallTabs([...INSTALL_TOOLS, third], []);
	assert.equal(tabs.length, INSTALL_TOOLS.length + 1);
	assert.equal(tabs.at(-1).id, 'tool-three');
	assert.equal(tabs.at(-1).name, 'Tool Three');
});

test('a tab is tested only when a passing setup for its tool is listed', () => {
	const rows = [{ tool: 'claude-code' }];
	const [claude, codex] = buildInstallTabs(INSTALL_TOOLS, rows);
	assert.equal(claude.tested, true);
	assert.equal(codex.tested, false);
	assert.equal(isToolTested({ testedAs: 'codex' }, []), false);
});

test('the page no longer says Codex is untested', () => {
	const page = read('src/pages/install.astro');
	assert.equal(/not yet tested/i.test(page), false);
	assert.equal(/not yet tested/i.test(read('src/data/install-tools.mjs')), false);
});

test('the page builds its tabs from the data and reads tested data through the existing loader', () => {
	const page = read('src/pages/install.astro');
	assert.match(page, /buildInstallTabs\(INSTALL_TOOLS, rows\)/);
	assert.match(page, /loadTestedSetups/);
	assert.equal(/fetch\(/.test(page), false);
});

test('address fragment selects a tab only when it names one', () => {
	const ids = ['claude-code', 'codex'];
	assert.equal(tabIdFromHash('#codex', ids), 'codex');
	assert.equal(tabIdFromHash('#claude-code', ids), 'claude-code');
	assert.equal(tabIdFromHash('#nope', ids), null);
	assert.equal(tabIdFromHash('', ids), null);
	assert.equal(tabIdFromHash(undefined, ids), null);
});

test('arrow keys wrap, Home and End jump, other keys do nothing', () => {
	assert.equal(nextTabIndex('ArrowRight', 0, 2), 1);
	assert.equal(nextTabIndex('ArrowRight', 1, 2), 0);
	assert.equal(nextTabIndex('ArrowLeft', 0, 2), 1);
	assert.equal(nextTabIndex('ArrowLeft', 1, 2), 0);
	assert.equal(nextTabIndex('Home', 1, 3), 0);
	assert.equal(nextTabIndex('End', 0, 3), 2);
	assert.equal(nextTabIndex('Tab', 0, 3), null);
	assert.equal(nextTabIndex('ArrowDown', 0, 3), null);
});
