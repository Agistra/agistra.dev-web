// Run after `npm run build` (npm run test:dist). Checks the built page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INSTALL_PROMPT } from '../src/data/install-prompt.mjs';

// Decode the entities Astro writes inside text (quotes, ampersands).
const unescapeHtml = (t) =>
	t.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const html = readFileSync(new URL('../dist/install/index.html', import.meta.url), 'utf8');
const body = html.slice(html.indexOf('<body'));

test('built page contains the exact prompt as selectable text', () => {
	assert.ok(unescapeHtml(html).includes(`<code>${INSTALL_PROMPT}</code>`));
});

test('built page links only to allowed hosts', () => {
	const allowed = ['agistra.dev', 'github.com', 'raw.githubusercontent.com'];
	const hrefs = [...body.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
	assert.ok(hrefs.length > 0);
	for (const h of hrefs) {
		if (!/^https?:\/\//.test(h)) continue;
		const u = new URL(h);
		const ok =
			allowed.includes(u.hostname) &&
			(u.hostname !== 'github.com' || u.pathname.startsWith('/Agistra/')) &&
			(u.hostname !== 'raw.githubusercontent.com' || u.pathname.startsWith('/Agistra/'));
		assert.ok(ok, `disallowed link: ${h}`);
	}
});

test('built page carries the exact trust line', () => {
	const line = 'Take the install prompt only from agistra.dev or github.com/Agistra/agistra.dev.';
	const m = body.match(/<p class="install__warn"[^>]*>([^<]*)<\/p>/);
	assert.ok(m, 'trust line element not found');
	assert.equal(m[1], line);
	assert.equal(body.includes('agistra.ai'), false);
});

test('built page has no input fields', () => {
	assert.equal(/<input|<textarea|<form/i.test(body), false);
});

// Tabs (task_17).
import { INSTALL_TOOLS } from '../src/data/install-tools.mjs';

const decoded = unescapeHtml(html);
const panels = [...body.matchAll(/<section class="install-panel[^"]*" id="install-panel-([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)];

test('built page has one tab and one panel per tool, in data order', () => {
	const tabIds = [...body.matchAll(/<button[^>]*role="tab"[^>]*id="install-tab-([^"]+)"/g)].map((m) => m[1]);
	assert.deepEqual(tabIds, INSTALL_TOOLS.map((t) => t.id));
	assert.deepEqual(panels.map((m) => m[1]), INSTALL_TOOLS.map((t) => t.id));
});

test('first tab is selected by default and the rest are out of the tab order', () => {
	const tabs = [...body.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
	assert.match(tabs[0], /aria-selected="true"/);
	assert.match(tabs[0], /tabindex="0"/);
	for (const t of tabs.slice(1)) {
		assert.match(t, /aria-selected="false"/);
		assert.match(t, /tabindex="-1"/);
	}
	assert.match(body, /role="tablist"[^>]*\bhidden\b/);
});

test('no-JavaScript output shows every panel with its heading and the prompt', () => {
	for (const [, id, inner] of panels) {
		const tool = INSTALL_TOOLS.find((t) => t.id === id);
		assert.ok(new RegExp(`<h2 class="install-panel__heading"[^>]*>${tool.name}</h2>`).test(inner), id);
		assert.ok(unescapeHtml(inner).includes(`<code>${INSTALL_PROMPT}</code>`), id);
		assert.equal(/\bhidden\b/.test(inner.split('<pre')[0]), false, id);
	}
	assert.equal(decoded.split(`<code>${INSTALL_PROMPT}</code>`).length - 1, INSTALL_TOOLS.length);
});

test('Codex panel has the network command and the old sentence is gone', () => {
	const codex = panels.find((m) => m[1] === 'codex')[2];
	assert.ok(codex.includes('codex --sandbox workspace-write --ask-for-approval on-request -c sandbox_workspace_write.network_access=true'));
	assert.equal(/not yet tested/i.test(body), false);
});

test('every panel says whether its tool is tested and links the tested setups page', () => {
	for (const [, id, inner] of panels) {
		assert.match(inner, /<p class="install-panel__tested"[^>]*>[\s\S]*href="[^"]*tested-setups\/"/, id);
	}
});
