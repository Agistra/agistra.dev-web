import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { INSTALL_PROMPT } from '../src/data/install-prompt.mjs';

const dir = new URL('../src/content/docs/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.mdx'));
// Normalise line endings so the tests pass in a CRLF checkout too (core.autocrlf=true).
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (f) => lf(readFileSync(new URL(f, dir), 'utf8'));
const front = (src) => Object.fromEntries(
	[...src.match(/^---\n([\s\S]*?)\n---/)[1].matchAll(/^(\w+):\s*"?(.*?)"?\s*$/gm)].map((m) => [m[1], m[2]]),
);

test('the five guide pages exist in order', () => {
	const pages = files.map((f) => ({ f, ...front(read(f)) })).sort((a, b) => a.order - b.order);
	assert.deepEqual(
		pages.map((p) => [p.f, p.title, Number(p.order)]),
		[
			['install.mdx', 'Install', 0],
			['set-up.mdx', 'Set up', 1],
			['first-project.mdx', 'First project', 2],
			['customising.mdx', 'Add your own skills, rules and tips', 3],
			['update-and-troubleshooting.mdx', 'Update and troubleshooting', 4],
		],
	);
	for (const p of pages) assert.ok(p.description.length > 10, p.f);
});

test('the old quickstart page is gone and redirected', () => {
	assert.equal(existsSync(new URL('quickstart.mdx', dir)), false);
	assert.match(lf(readFileSync(new URL('../astro.config.mjs', import.meta.url), 'utf8')), /'\/docs\/quickstart': '\/docs\/install\/'/);
});

test('no page copies the install prompt text', () => {
	for (const f of files) {
		const src = read(f);
		assert.equal(src.includes('Install the Agistra hub for me'), false, f);
		assert.equal(src.includes(INSTALL_PROMPT.split('\n')[1]), false, f);
	}
});

test('the install page links to /install/ and states the trust line', () => {
	const src = read('install.mdx');
	assert.ok(src.includes('](/install/)'));
	assert.ok(src.includes('agistra.dev or github.com/Agistra/agistra.dev'));
});

test('the pages mention the windows-specific commands', () => {
	assert.ok(read('set-up.mdx').includes('npm.cmd'));
	assert.ok(read('update-and-troubleshooting.mdx').includes('CLAUDE_CODE_GIT_BASH_PATH'));
});

test('the customising page links from the quickstart next steps and states the rules', () => {
	assert.ok(read('first-project.mdx').includes('](/docs/customising/)'));
	const src = read('customising.mdx');
	for (const t of ['custom/agents/<agent>-custom.md', 'custom/skills/<skill>/SKILL.md', 'custom/tips.json', 'never override', 'never touch']) {
		assert.ok(src.includes(t), t);
	}
});
