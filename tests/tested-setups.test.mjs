// Loader unit tests and the page-level checks for /tested-setups/ (ADR-075).
// The page tests build the site into a temp folder against fixture files, so
// they need no network and no prior `npm run build`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildRows,
	validateTestedSetups,
	loadTestedSetups,
	RECENT_RELEASE_COUNT,
	TESTED_SETUPS_URL,
} from '../src/data/tested-setups.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const load = (name) => JSON.parse(readFileSync(fixture(name), 'utf8'));
const root = fileURLToPath(new URL('..', import.meta.url));

const rec = (over) => ({
	release: '1.6.2', date: '2026-12-05', tier: 'dev', os: 'macos', osVersion: 'macOS 15.2',
	tool: 'claude-code', toolVersion: '2.1.0', ran: 'ai-install', result: 'pass', by: 'tester', ...over,
});
const data = (records, releases = ['1.6.2', '1.6.1', '1.6.0', '1.5.0']) => ({ generatedAt: 'x', releases, records });

// ---- filters ---------------------------------------------------------------

test('the recent-release window is 3', () => {
	assert.equal(RECENT_RELEASE_COUNT, 3);
});

test('a failing record is dropped', () => {
	assert.deepEqual(buildRows(data([rec({ result: 'fail' })])), []);
});

test('a newer failing release drops the row, even with an older pass', () => {
	const rows = buildRows(data([rec({ release: '1.6.0' }), rec({ release: '1.6.2', result: 'fail' })]));
	assert.deepEqual(rows, []);
});

test('a fail on the newest release drops the row even when another record for it passed', () => {
	assert.deepEqual(buildRows(data([rec(), rec({ result: 'fail', date: '2026-12-06' })])), []);
});

test('a newest release that passes after an older fail shows the row', () => {
	const rows = buildRows(data([rec({ release: '1.6.0', result: 'fail' }), rec({ release: '1.6.2' })]));
	assert.deepEqual(rows.map((r) => [r.release, r.date]), [['1.6.2', '2026-12-05']]);
});

test('paid-tier records are dropped, free tiers kept', () => {
	for (const tier of ['dev:sub', 'dev:sub:graph', 'ops']) assert.deepEqual(buildRows(data([rec({ tier })])), [], tier);
	for (const tier of ['dev', 'dev:graph']) assert.equal(buildRows(data([rec({ tier })])).length, 1, tier);
});

test('a group whose newest release is older than the 3 newest releases is dropped', () => {
	assert.equal(buildRows(data([rec({ release: '1.6.0' })])).length, 1);
	assert.deepEqual(buildRows(data([rec({ release: '1.5.0' })])), []);
	assert.deepEqual(buildRows(data([rec({ release: '0.9.0' })])), []); // not in releases at all
});

test('the newest release is kept for each group, with its date', () => {
	const rows = buildRows(
		data([
			rec({ release: '1.6.0', date: '2026-11-20' }),
			rec({ release: '1.6.2', date: '2026-12-05' }),
			rec({ release: '1.6.1', date: '2026-11-28' }),
		]),
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].release, '1.6.2');
	assert.equal(rows[0].date, '2026-12-05');
});

test('records differing in tool, OS, OS version, tier or what ran are separate groups', () => {
	const rows = buildRows(
		data([
			rec({}),
			rec({ os: 'windows', osVersion: 'Windows 11 Pro 24H2' }),
			rec({ osVersion: 'macOS 14.6' }),
			rec({ tier: 'dev:graph' }),
			rec({ ran: 'manual' }),
			rec({ tool: 'cursor' }),
		]),
	);
	assert.equal(rows.length, 6);
});

test('labels: version after the tool name, and "No agent (hub commands)" for none', () => {
	const rows = buildRows(data([rec({}), rec({ tool: 'none', toolVersion: null, ran: 'hub-commands' })]));
	assert.deepEqual(rows.map((r) => r.toolLabel), ['Claude Code 2.1.0', 'No agent (hub commands)']);
});

test('the fixture yields exactly the expected rows', () => {
	const rows = buildRows(load('tested-setups.json')).map((r) => [r.toolLabel, r.os, r.tier, r.ran, r.release, r.date]);
	assert.deepEqual(rows, [
		['Claude Code 2.1.0', 'macOS 15.2', 'dev', 'AI install', '1.6.2', '2026-12-05'],
		['No agent (hub commands)', 'Windows 11 Pro 24H2', 'dev', 'Hub commands', '1.6.2', '2026-12-05'],
		['No agent (hub commands)', 'Ubuntu 24.04.1 LTS', 'dev:graph', 'Hub commands', '1.6.1', '2026-11-28'],
	]);
});

test('the OS column shows the OS once: osVersion alone, never "<os> <osVersion>"', () => {
	const rows = buildRows(data([rec({ os: 'linux', osVersion: 'Ubuntu 26.04.1 LTS', tool: 'none', toolVersion: null, ran: 'hub-commands' })]));
	assert.equal(rows[0].os, 'Ubuntu 26.04.1 LTS');
});

test('the empty fixture yields no rows', () => {
	assert.deepEqual(buildRows(load('tested-setups-empty.json')), []);
});

// ---- producer schema -------------------------------------------------------

// Mirrors schemas/tested-setup.schema.json in setchin-agent-profiles (ADR-075),
// the record shape the producer writes. Fixtures must follow it, so a drifting
// fixture cannot hide a loader that disagrees with the real asset.
const SCHEMA_ENUMS = {
	tier: ['dev', 'dev:graph', 'dev:sub', 'dev:sub:graph', 'ops'],
	os: ['windows', 'linux', 'macos'],
	tool: ['claude-code', 'codex', 'cursor', 'copilot', 'none'],
	ran: ['hub-commands', 'live-agent', 'ai-install', 'manual'],
	result: ['pass', 'fail'],
	by: ['tester', 'team-lead', 'ci'],
};
const SCHEMA_KEYS = ['release', 'date', 'tier', 'os', 'osVersion', 'tool', 'toolVersion', 'ran', 'result', 'by', 'evidence'];

function schemaProblems(r) {
	const out = [];
	for (const k of Object.keys(r)) if (!SCHEMA_KEYS.includes(k)) out.push(`unknown key ${k}`);
	for (const k of SCHEMA_KEYS.filter((k) => k !== 'evidence')) if (!(k in r)) out.push(`missing ${k}`);
	if (!/^\d+\.\d+\.\d+$/.test(r.release)) out.push('release is not X.Y.Z');
	if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) out.push('date is not YYYY-MM-DD');
	for (const [k, allowed] of Object.entries(SCHEMA_ENUMS)) if (!allowed.includes(r[k])) out.push(`${k} "${r[k]}" not in enum`);
	if (typeof r.osVersion !== 'string' || r.osVersion === '') out.push('osVersion is empty');
	if (r.tool === 'none' ? r.toolVersion !== null : typeof r.toolVersion !== 'string' || r.toolVersion === '') {
		out.push(`toolVersion "${r.toolVersion}" invalid for tool "${r.tool}"`);
	}
	if ('evidence' in r && (typeof r.evidence !== 'string' || r.evidence === '')) out.push('evidence is empty');
	return out;
}

test('the schema check itself rejects a record that breaks the producer rules', () => {
	assert.deepEqual(schemaProblems(rec({})), []);
	assert.ok(schemaProblems(rec({ os: 'macOS' })).length > 0);
	assert.ok(schemaProblems(rec({ tool: 'none', toolVersion: '' })).length > 0);
	assert.ok(schemaProblems(rec({ toolVersion: null })).length > 0);
});

test('every record in every fixture follows the producer schema', () => {
	for (const name of ['tested-setups.json', 'tested-setups-empty.json']) {
		load(name).records.forEach((r, i) => assert.deepEqual(schemaProblems(r), [], `${name} records[${i}]`));
	}
	// the main fixture covers a real tool with a string version and a "none" with null
	const records = load('tested-setups.json').records;
	assert.ok(records.some((r) => r.tool !== 'none' && typeof r.toolVersion === 'string' && r.toolVersion !== ''));
	assert.ok(records.some((r) => r.tool === 'none' && r.toolVersion === null));
});

// ---- validation and loading ------------------------------------------------

test('invalid data is rejected with a clear message', () => {
	assert.throws(() => validateTestedSetups(null), /not a JSON object/);
	assert.throws(() => validateTestedSetups({ releases: [], records: [] }), /"releases"/);
	assert.throws(() => validateTestedSetups({ releases: ['1.0.0'] }), /"records"/);
	assert.throws(() => validateTestedSetups(data([rec({ tool: 'vim' })])), /records\[0\]\.tool/);
	assert.throws(() => validateTestedSetups(data([rec({ tier: 'free' })])), /records\[0\]\.tier/);
	assert.throws(() => validateTestedSetups(data([rec({ ran: 'guessed' })])), /records\[0\]\.ran/);
	assert.throws(() => validateTestedSetups(data([rec({ date: 'yesterday' })])), /records\[0\]\.date/);
	assert.throws(() => validateTestedSetups(data([rec({ result: undefined })])), /records\[0\]\.result/);
	// producer schema: os is a lowercase enum
	for (const os of ['macOS', 'Ubuntu', 'darwin']) assert.throws(() => validateTestedSetups(data([rec({ os })])), /records\[0\]\.os/, os);
	for (const os of ['windows', 'linux', 'macos']) validateTestedSetups(data([rec({ os })]));
	// producer schema: toolVersion is null for "none", a non-empty string otherwise
	const none = { tool: 'none', ran: 'hub-commands' };
	validateTestedSetups(data([rec({ ...none, toolVersion: null })]));
	for (const toolVersion of ['', '1.0', undefined]) {
		assert.throws(() => validateTestedSetups(data([rec({ ...none, toolVersion })])), /records\[0\]\.toolVersion must be null/, String(toolVersion));
	}
	for (const toolVersion of [null, '', '  ', undefined, 2]) {
		assert.throws(() => validateTestedSetups(data([rec({ toolVersion })])), /records\[0\]\.toolVersion must be a non-empty string/, String(toolVersion));
	}
});

test('loadTestedSetups reads TESTED_SETUPS_FILE and reports the last release', async () => {
	const out = await loadTestedSetups({ TESTED_SETUPS_FILE: fixture('tested-setups.json') });
	assert.equal(out.lastRelease, '1.6.2');
	assert.equal(out.rows.length, 3);
});

test('loadTestedSetups fails on a missing file, invalid JSON and a failed fetch, with no fallback', async () => {
	await assert.rejects(loadTestedSetups({ TESTED_SETUPS_FILE: fixture('does-not-exist.json') }), /could not read .*no fallback/);
	await assert.rejects(loadTestedSetups({ TESTED_SETUPS_FILE: fixture('tested-setups-invalid.json') }), /"releases".*source:/);
	await assert.rejects(loadTestedSetups({}, async () => ({ ok: false, status: 404 })), /HTTP 404/);
	await assert.rejects(loadTestedSetups({}, async () => { throw new Error('offline'); }), /offline/);
});

test('with no override, the loader fetches the latest-release asset', async () => {
	let url;
	const body = JSON.stringify(load('tested-setups.json'));
	const out = await loadTestedSetups({}, async (u) => { url = u; return { ok: true, text: async () => body }; });
	assert.equal(url, TESTED_SETUPS_URL);
	assert.equal(url, 'https://github.com/Agistra/agistra.dev/releases/latest/download/tested-setups.json');
	assert.equal(out.rows.length, 3);
});

// ---- wording ---------------------------------------------------------------

/** Words in the page that promise or mention support. Any case. */
export const supportWords = (html) =>
	html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').match(/support\w*/gi) ?? [];

test('the wording check catches "supported" and "Support"', () => {
	assert.deepEqual(supportWords('<p>Officially supported</p>'), ['supported']);
	assert.deepEqual(supportWords('<a title="SUPPORT">x</a>'), ['SUPPORT']);
	assert.deepEqual(supportWords('<style>.support{}</style><p>tested</p>'), []);
});

// ---- built page ------------------------------------------------------------

function buildSite(env) {
	const out = mkdtempSync(join(tmpdir(), 'tested-setups-'));
	const run = spawnSync(process.execPath, ['node_modules/astro/astro.js', 'build', '--outDir', out], {
		cwd: root,
		// The other pages are not under test here: keep /progress/ off and give the home page
		// its fixture, so no build asks GitHub for anything.
		env: {
			...process.env,
			INTEGRATIONS_FILE: fixture('integrations.json'),
			PROGRESS_FILE: fixture('progress.json'),
			PROGRESS_LIVE: 'false',
			...env,
		},
		encoding: 'utf8',
	});
	return { out, run, page: () => readFileSync(join(out, 'tested-setups', 'index.html'), 'utf8') };
}

test('built page shows exactly the expected rows and no "support" wording', () => {
	const { out, run, page } = buildSite({ TESTED_SETUPS_FILE: fixture('tested-setups.json') });
	try {
		assert.equal(run.status, 0, run.stdout + run.stderr);
		const html = page();
		const bodyRows = [...html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
			[...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => c[1].replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ').trim()),
		);
		assert.deepEqual(bodyRows, [
			['Claude Code 2.1.0', 'macOS 15.2', 'dev', 'AI install', '1.6.2 · 2026-12-05'],
			['No agent (hub commands)', 'Windows 11 Pro 24H2', 'dev', 'Hub commands', '1.6.2 · 2026-12-05'],
			['No agent (hub commands)', 'Ubuntu 24.04.1 LTS', 'dev:graph', 'Hub commands', '1.6.1 · 2026-11-28'],
		]);
		assert.match(html, /<h1[^>]*>Tested setups<\/h1>/);
		assert.match(html, /We have not tested setups that are not listed\./);
		assert.match(html, /Built from release test records\. Last release: 1\.6\.2/);
		assert.doesNotMatch(html, /No setups were tested/);
		assert.deepEqual(supportWords(html), []);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test('built page with no qualifying rows shows the empty state and no table', () => {
	const { out, run, page } = buildSite({ TESTED_SETUPS_FILE: fixture('tested-setups-empty.json') });
	try {
		assert.equal(run.status, 0, run.stdout + run.stderr);
		const html = page();
		assert.match(html, /No setups were tested in the last 3 releases\./);
		assert.doesNotMatch(html, /<table|<tbody/);
		assert.deepEqual(supportWords(html), []);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test('the build fails with a clear message on a missing or invalid file', () => {
	for (const [file, message] of [
		['does-not-exist.json', /could not read .*does-not-exist\.json/],
		['tested-setups-invalid.json', /"releases" must be a non-empty array/],
	]) {
		const { out, run } = buildSite({ TESTED_SETUPS_FILE: fixture(file) });
		try {
			assert.notEqual(run.status, 0, file);
			assert.match(run.stdout + run.stderr, message, file);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	}
});
