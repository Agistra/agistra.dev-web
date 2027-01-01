// Loader unit tests and the page-level checks for the Integrations section (task_10).
// The page tests build the site into a temp folder against fixture files, so
// they need no network and no prior `npm run build`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildIntegrations,
	validateIntegrations,
	loadIntegrations,
	safeHref,
	splitCode,
	compareLink,
	INTEGRATIONS_URL,
	COMPARE_LINK,
	COMPARE_LINK_LIVE,
} from '../src/data/integrations.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const load = (name) => JSON.parse(readFileSync(fixture(name), 'utf8'));
const root = fileURLToPath(new URL('..', import.meta.url));

const entry = (over) => ({
	id: 'x', name: 'X', group: 'service', purpose: 'Does x.', enable: 'Turn on x.', docs: 'https://example.com/x',
	tiers: { dev: 'optional' }, ...over,
});
const data = (...entries) => ({ entries });
const names = (rows) => rows.map((r) => r.name);

// ---- selection -------------------------------------------------------------

test('only entries with a dev mark are shown, in the file order, split by group', () => {
	const rows = buildIntegrations(
		data(
			entry({ id: 'a', name: 'A' }),
			entry({ id: 'b', name: 'B', tiers: { 'dev:sub': 'built-in' } }),
			entry({ id: 'c', name: 'C', group: 'works-in', tiers: { dev: 'built-in' } }),
			entry({ id: 'd', name: 'D', tiers: { dev: 'built-in' } }),
			entry({ id: 'e', name: 'E', tiers: { ops: 'optional' } }),
		),
	);
	assert.deepEqual(names(rows.services), ['A', 'D']);
	assert.deepEqual(names(rows.worksIn), ['C']);
});

test('a feature is shown only when the free tier marks it optional', () => {
	const rows = buildIntegrations(
		data(
			entry({ id: 'f1', name: 'F1', group: 'feature', tiers: { dev: 'optional' } }),
			entry({ id: 'f2', name: 'F2', group: 'feature', tiers: { dev: 'built-in' } }),
			entry({ id: 'f3', name: 'F3', group: 'feature', tiers: { dev: 'add-on' } }),
		),
	);
	assert.deepEqual(names(rows.services), ['F1']);
});

test('an add-on on the free tier is never shown, in any group', () => {
	const rows = buildIntegrations(
		data(
			entry({ id: 'a', name: 'A', tiers: { dev: 'add-on' } }),
			entry({ id: 'b', name: 'B', group: 'works-in', tiers: { dev: 'add-on' } }),
			entry({ id: 'c', name: 'C', group: 'feature', tiers: { dev: 'add-on' } }),
			entry({ id: 'd', name: 'D', tiers: { dev: 'built-in' } }),
		),
	);
	assert.deepEqual(names(rows.services), ['D']);
	assert.deepEqual(rows.worksIn, []);
});

test('the fixture yields exactly the entries the file marks for the free tier', () => {
	const file = load('integrations.json');
	const expected = file.entries
		.filter((e) => ['built-in', 'optional'].includes(e.tiers.dev) && (e.group !== 'feature' || e.tiers.dev === 'optional'))
		.map((e) => e.name);
	const rows = buildIntegrations(file);
	assert.deepEqual([...names(rows.services), ...names(rows.worksIn)].sort(), [...expected].sort());
	assert.ok(expected.length > 0);
	// the opt-in error-report row is in; the paid entries are not
	assert.ok(names(rows.services).includes('Hub error reports'));
	for (const paid of ['Obsidian', 'qmd', 'LangGraph runtime', 'Telegram bot (Ops)', 'Paid Canary', 'Graphify', 'Anthropic or OpenAI key (Graph)']) {
		assert.ok(!names(rows.services).includes(paid), paid);
	}
});

test('the file text is passed through unchanged', () => {
	const file = load('integrations.json');
	const e = file.entries.find((x) => x.id === 'hub-error-reports');
	const row = buildIntegrations(file).services.find((r) => r.name === e.name);
	assert.equal(row.purpose, e.purpose);
	assert.equal(row.enable, e.enable);
});

// ---- links and text --------------------------------------------------------

test('only http(s) links are kept', () => {
	assert.equal(safeHref('https://cli.github.com/manual/'), 'https://cli.github.com/manual/');
	assert.equal(safeHref('http://example.com/a'), 'http://example.com/a');
	for (const bad of ['javascript:alert(1)', 'JaVaScript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://x.test/', 'docs/relay-setup.md', 'INSTALL.md', '//evil.test/x', '', undefined, null, 5]) {
		assert.equal(safeHref(bad), null, String(bad));
	}
});

test('a relative docs path gives a row with no link', () => {
	assert.equal(buildIntegrations(data(entry({ docs: 'docs/relay-setup.md' }))).services[0].href, null);
});

test('code spans split out of the text; the rest stays plain', () => {
	assert.deepEqual(splitCode('Run `npm run setup` now.'), [
		{ code: false, text: 'Run ' }, { code: true, text: 'npm run setup' }, { code: false, text: ' now.' },
	]);
	assert.deepEqual(splitCode('no code <b>here</b>'), [{ code: false, text: 'no code <b>here</b>' }]);
	assert.deepEqual(splitCode('odd ` tick'), [{ code: false, text: 'odd ` tick' }]);
});

// ---- validation and loading ------------------------------------------------

test('unexpected shapes are rejected with a clear message', () => {
	assert.throws(() => validateIntegrations(null), /not a JSON object/);
	assert.throws(() => validateIntegrations([]), /not a JSON object/);
	assert.throws(() => validateIntegrations({}), /"entries"/);
	assert.throws(() => validateIntegrations({ entries: [] }), /"entries"/);
	assert.throws(() => validateIntegrations(data(null)), /entries\[0\] is not an object/);
	assert.throws(() => validateIntegrations(data(entry({ id: '' }))), /entries\[0\]\.id/);
	assert.throws(() => validateIntegrations(data(entry({ tiers: [] }))), /entries\[0\]\.tiers/);
	assert.throws(() => validateIntegrations(data(entry({ tiers: { dev: 'free' } }))), /tiers\.dev "free"/);
	assert.throws(() => validateIntegrations(data(entry({ group: 'other' }))), /entries\[0\]\.group/);
	for (const key of ['name', 'purpose', 'enable']) {
		for (const v of [undefined, '', '  ', 5, { a: 1 }]) {
			assert.throws(() => validateIntegrations(data(entry({ [key]: v }))), new RegExp(`entries\\[0\\]\\.${key}`), `${key} ${JSON.stringify(v)}`);
		}
	}
	assert.throws(() => validateIntegrations(data(entry({ docs: 5 }))), /entries\[0\]\.docs/);
});

test('unknown fields are ignored; a malformed paid entry does not matter', () => {
	validateIntegrations({ extra: 1, entries: [entry({ futureField: [1, 2] }), { id: 'p', tiers: { ops: 'built-in' }, name: 7 }] });
	const rows = buildIntegrations({ entries: [entry({ futureField: [1] })] });
	assert.deepEqual(Object.keys(rows.services[0]).sort(), ['enable', 'href', 'name', 'purpose']);
});

test('the real fixture passes validation', () => {
	validateIntegrations(load('integrations.json'));
});

test('loadIntegrations reads INTEGRATIONS_FILE', async () => {
	const out = await loadIntegrations({ INTEGRATIONS_FILE: fixture('integrations.json') });
	assert.ok(out.services.length > 0 && out.worksIn.length > 0);
});

test('loadIntegrations fails on a missing file, bad shape, no free entries and a failed fetch, with no fallback', async () => {
	await assert.rejects(loadIntegrations({ INTEGRATIONS_FILE: fixture('does-not-exist.json') }), /could not read .*no fallback/);
	await assert.rejects(loadIntegrations({ INTEGRATIONS_FILE: fixture('integrations-invalid.json') }), /"entries".*source:/);
	await assert.rejects(loadIntegrations({}, async () => ({ ok: false, status: 404 })), /HTTP 404/);
	await assert.rejects(loadIntegrations({}, async () => { throw new Error('offline'); }), /offline/);
	await assert.rejects(loadIntegrations({}, async () => ({ ok: true, text: async () => 'not json' })), /not valid JSON/);
	await assert.rejects(
		loadIntegrations({}, async () => ({ ok: true, text: async () => JSON.stringify(data(entry({ tiers: { ops: 'built-in' } }))) })),
		/no free-tier entries/,
	);
});

test('with no override, the loader fetches the latest-release asset', async () => {
	let url;
	const body = JSON.stringify(load('integrations.json'));
	const out = await loadIntegrations({}, async (u) => { url = u; return { ok: true, text: async () => body }; });
	assert.equal(url, INTEGRATIONS_URL);
	assert.equal(url, 'https://github.com/Agistra/agistra.dev/releases/latest/download/integrations.json');
	assert.ok(out.services.length > 0);
});

// ---- the comparison link switch --------------------------------------------

test('the comparison link has the decided text and address', () => {
	assert.deepEqual(COMPARE_LINK, { text: 'Compare every tier on agistra.ai', href: 'https://agistra.ai/pricing/#compare' });
});

test('the switch gives the link or null', () => {
	assert.deepEqual(compareLink({}), COMPARE_LINK_LIVE ? COMPARE_LINK : null);
	assert.deepEqual(compareLink({ INTEGRATIONS_COMPARE_LINK: 'on' }), COMPARE_LINK);
	assert.equal(compareLink({ INTEGRATIONS_COMPARE_LINK: 'off' }), null);
});

// ---- built page ------------------------------------------------------------

function buildSite(env) {
	const out = mkdtempSync(join(tmpdir(), 'integrations-'));
	const run = spawnSync(process.execPath, ['node_modules/astro/astro.js', 'build', '--outDir', out], {
		cwd: root,
		// /progress/ is not under test here: keep it off, so no build asks GitHub for it.
		env: {
			...process.env,
			TESTED_SETUPS_FILE: fixture('tested-setups.json'),
			PROGRESS_FILE: fixture('progress.json'),
			PROGRESS_LIVE: 'false',
			...env,
		},
		encoding: 'utf8',
	});
	return { out, run, page: () => readFileSync(join(out, 'index.html'), 'utf8') };
}

const clean = (s) =>
	s.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
		.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const sectionOf = (html) => html.match(/<section id="integrations"[\s\S]*?<\/section>/)[0];
const tableRows = (html) =>
	[...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((t) =>
		[...t[0].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
			[...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => clean(c[1].replace(/<code[^>]*>([\s\S]*?)<\/code>/g, '`$1`'))),
		),
	);

test('built page shows exactly the free entries, the file text as is, and no paid entry', () => {
	const { out, run, page } = buildSite({ INTEGRATIONS_FILE: fixture('integrations.json'), INTEGRATIONS_COMPARE_LINK: 'on' });
	try {
		assert.equal(run.status, 0, run.stdout + run.stderr);
		const html = page();
		const section = sectionOf(html);
		const file = load('integrations.json');
		const free = file.entries.filter((e) => ['built-in', 'optional'].includes(e.tiers.dev));
		const rowsOf = (list) => list.map((e) => [e.name, e.purpose, e.enable]);
		const [services, worksIn] = tableRows(section);
		assert.deepEqual(services, rowsOf(free.filter((e) => e.group === 'service' || (e.group === 'feature' && e.tiers.dev === 'optional'))));
		assert.deepEqual(worksIn, rowsOf(free.filter((e) => e.group === 'works-in')));
		assert.match(section, /<p class="eyebrow[^>]*>Integrations<\/p>/);
		assert.match(section, /<h2[^>]*>What the free hub connects to<\/h2>/);
		assert.ok(clean(section).includes('Each service below is off until you set it up. Your tasks and memory stay as files in your hub.'));
		assert.ok(clean(section).includes('Sub, Ops and the Graph add-on connect to more. Compare every tier on agistra.ai'));
		assert.match(section, /<h3[^>]*>Services<\/h3>/);
		assert.match(section, /<h3[^>]*>Runs in<\/h3>/);
		assert.equal((section.match(/<th scope="col"/g) ?? []).length, 6);
		// table semantics survive display:block on phones: explicit ARIA roles on every part
		for (const t of section.match(/<table[\s\S]*?<\/table>/g)) {
			assert.match(t, /<table[^>]*role="table"/);
			assert.equal((t.match(/role="rowgroup"/g) ?? []).length, 2);
			assert.equal((t.match(/<tr\b/g) ?? []).length, (t.match(/<tr[^>]*role="row"/g) ?? []).length);
			assert.equal((t.match(/<th scope="col"[^>]*role="columnheader"/g) ?? []).length, 3);
			assert.equal((t.match(/<th scope="row"[^>]*role="rowheader"/g) ?? []).length, (t.match(/<th scope="row"/g) ?? []).length);
			assert.equal((t.match(/<td\b[^>]*role="cell"/g) ?? []).length, (t.match(/<td\b/g) ?? []).length);
		}
		// paid entries: nothing of them on the page, apart from the one line that names the tiers
		const rest = html.replace('Sub, Ops and the Graph add-on connect to more.', '');
		for (const text of ['PAID-ONLY-TEXT', 'PAID-ONLY-ENABLE', 'Paid Canary', 'Chat with the CAO agent from Telegram', 'Telegram bot (Ops)', 'Obsidian', 'LangGraph', 'semantic extraction', 'Graphify', 'Graph add-on']) {
			assert.ok(!rest.includes(text), `page must not contain "${text}"`);
		}
		// the link, with its switch on
		assert.match(section, /<a href="https:\/\/agistra\.ai\/pricing\/#compare"[^>]*>\s*Compare every tier on agistra\.ai\s*<\/a>/);
		// the tools are "tested", never "supported": the section links to what we have tested (#30)
		assert.match(section, /<a href="\/tested-setups\/"[^>]*>\s*setups we have tested\s*<\/a>/);
		assert.doesNotMatch(clean(section), /support/i);
		// the opt-in row is there with the file's words
		assert.match(clean(section), /Hub error reports Sends hub tool errors to Agistra, never your code or files; 90-day trial on Free\./);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test('changing an entry and rebuilding changes the page with no code edit; hostile text stays text', () => {
	const dir = mkdtempSync(join(tmpdir(), 'integrations-fx-'));
	const changed = load('integrations.json');
	const gh = changed.entries.find((e) => e.id === 'github');
	gh.purpose = 'CHANGED PURPOSE <script>alert(1)</script> & more.';
	gh.docs = 'javascript:alert(1)';
	changed.entries.find((e) => e.id === 'cursor').name = 'Cursor Renamed';
	changed.entries.find((e) => e.id === 'codex').tiers = { 'dev:sub': 'built-in' }; // no longer free
	const file = join(dir, 'integrations.json');
	writeFileSync(file, JSON.stringify(changed));
	const a = buildSite({ INTEGRATIONS_FILE: fixture('integrations.json') });
	const b = buildSite({ INTEGRATIONS_FILE: file });
	try {
		assert.equal(a.run.status, 0, a.run.stdout + a.run.stderr);
		assert.equal(b.run.status, 0, b.run.stdout + b.run.stderr);
		const before = sectionOf(a.page());
		const after = sectionOf(b.page());
		assert.notEqual(before, after);
		assert.ok(!before.includes('CHANGED PURPOSE') && before.includes('Cursor') && before.includes('Codex'));
		assert.ok(after.includes('CHANGED PURPOSE &lt;script&gt;alert(1)&lt;/script&gt; &amp; more.'));
		assert.ok(!after.includes('<script>alert(1)'));
		assert.ok(after.includes('Cursor Renamed'));
		assert.ok(!after.includes('Codex'));
		assert.ok(!/href="javascript:/i.test(b.page()));
		// every link in the section is http(s), or our own tested setups page
		for (const m of after.matchAll(/href="([^"]*)"/g)) assert.match(m[1], /^(https?:\/\/|\/tested-setups\/$)/, m[1]);
	} finally {
		rmSync(a.out, { recursive: true, force: true });
		rmSync(b.out, { recursive: true, force: true });
		rmSync(dir, { recursive: true, force: true });
	}
});

test('with the link switch off the section has no comparison link', () => {
	const { out, run, page } = buildSite({ INTEGRATIONS_FILE: fixture('integrations.json'), INTEGRATIONS_COMPARE_LINK: 'off' });
	try {
		assert.equal(run.status, 0, run.stdout + run.stderr);
		const section = sectionOf(page());
		assert.ok(clean(section).includes('Sub, Ops and the Graph add-on connect to more.'));
		assert.ok(!section.includes('Compare every tier'));
		assert.ok(!section.includes('agistra.ai/pricing'));
		assert.match(section, /<table/); // the tables are still there
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test('the build fails with a clear message on a missing or unexpected file', () => {
	for (const [file, message] of [
		['does-not-exist.json', /could not read .*does-not-exist\.json/],
		['integrations-invalid.json', /"entries" must be a non-empty array/],
	]) {
		const { out, run } = buildSite({ INTEGRATIONS_FILE: fixture(file) });
		try {
			assert.notEqual(run.status, 0, file);
			assert.match(run.stdout + run.stderr, message, file);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	}
});
