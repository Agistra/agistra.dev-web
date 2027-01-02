// Loader, view, deploy check and page-level tests for /progress/. The fixture
// holds made-up figures and lines. No test needs the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
	buildView,
	isProgressLive,
	loadProgress,
	loadRepoCounts,
	validateProgress,
	RELEASES_API,
} from '../src/data/progress.mjs';
import { checkLivePage, readSetting, WAIT_MS } from '../scripts/check-progress.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));
const good = () => JSON.parse(readFileSync(fixture('progress.json'), 'utf8'));
const quiet = () => {};

/** A fetch that serves a release list and one file per release. `files[version]`: data, text or undefined (no asset). */
function github(files, { calls = [] } = {}) {
	const releases = Object.keys(files).map((version) => ({
		tag_name: `v${version}`,
		draft: false,
		prerelease: false,
		assets:
			files[version] === undefined
				? []
				: [{ name: 'progress.json', browser_download_url: `https://github.com/dl/${version}` }],
	}));
	return async (url, init = {}) => {
		calls.push({ url, auth: init.headers?.Authorization });
		if (url === RELEASES_API) return new Response(JSON.stringify(releases));
		const body = files[url.split('/').at(-1)];
		return new Response(typeof body === 'string' ? body : JSON.stringify(body));
	};
}

/** The fixture as the file of an earlier release. */
function earlier(version) {
	const data = good();
	data.version = version;
	data.releases = data.releases.slice(data.releases.findIndex((r) => r.version === version));
	return data;
}

// ---- shape -----------------------------------------------------------------

test('the fixture is valid', () => {
	assert.doesNotThrow(() => validateProgress(good()));
});

test('an unknown field or tier is refused, at every level', () => {
	for (const [change, message] of [
		[(d) => (d.extra = 1), /the file has an unknown field "extra"/],
		[(d) => (d.commits.authors = 1), /commits has an unknown field "authors"/],
		[(d) => (d.tickets.titles = []), /tickets has an unknown field "titles"/],
		[(d) => (d.releases[1].url = 'x'), /releases\[1\] has an unknown field "url"/],
		[(d) => (d.releases[0].lines[0].ticket = 1), /lines\[0\] has an unknown field "ticket"/],
		[(d) => (d.releases[0].lines[0].tiers = 'gold'), /tiers "gold" is not one of/],
	]) {
		const data = good();
		change(data);
		assert.throws(() => validateProgress(data), message);
	}
});

test('invalid data is refused', () => {
	for (const [change, message] of [
		[(d) => delete d.timeZone, /timeZone is missing/],
		[(d) => (d.schema = 2), /schema must be 1/],
		[(d) => (d.releasedAt = 'today'), /"releasedAt"/],
		[(d) => (d.commits.total += 1), /commits\.months add up to/],
		[(d) => (d.tickets.dropped += 1), /do not add up to closed/],
		[(d) => (d.releases = []), /non-empty array/],
		[(d) => (d.releases[0].lines = []), /lines must be a non-empty array/],
		[(d) => (d.version = '9.9.9'), /the newest release is not 9\.9\.9/],
	]) {
		const data = good();
		change(data);
		assert.throws(() => validateProgress(data), message);
	}
	assert.throws(() => validateProgress(null), /not an object/);
});

// ---- loading ---------------------------------------------------------------

test('PROGRESS_FILE: reads the file; a missing or invalid one fails', async () => {
	assert.equal((await loadProgress({ PROGRESS_FILE: fixture('progress.json') })).version, '2.1.0');
	await assert.rejects(loadProgress({ PROGRESS_FILE: fixture('no-such.json') }), /could not read/);
	await assert.rejects(loadProgress({ PROGRESS_FILE: fixture('tested-setups.json') }), /unknown field.*source:/);
});

test('the newest release with a valid file is used', async () => {
	const data = await loadProgress({}, github({ '2.0.1': earlier('2.0.1'), '2.1.0': good() }), quiet);
	assert.equal(data.version, '2.1.0');
});

test('a latest file that is missing or invalid falls back to the newest earlier valid one', async () => {
	const unknownTier = good();
	unknownTier.releases[0].lines[0].tiers = 'gold';
	for (const latest of [undefined, 'not json', unknownTier, earlier('2.0.1')]) {
		const warnings = [];
		const fetchFn = github({ '2.1.0': latest, '2.0.1': earlier('2.0.1') });
		const data = await loadProgress({}, fetchFn, (m) => warnings.push(m));
		assert.equal(data.version, '2.0.1');
		assert.equal(warnings.length, 1);
		assert.match(warnings[0], /release 2\.1\.0 skipped/);
	}
});

test('no valid file, or no release list, fails', async () => {
	await assert.rejects(loadProgress({}, github({ '2.1.0': '{}', '2.0.1': undefined }), quiet), /no public release has a valid/);
	await assert.rejects(loadProgress({}, async () => new Response('', { status: 403 }), quiet), /could not list the releases: HTTP 403/);
});

test('the token goes to the API only, never to a download', async () => {
	const calls = [];
	await loadProgress({ GITHUB_TOKEN: 'made-up-token' }, github({ '2.1.0': good() }, { calls }), quiet);
	assert.deepEqual(
		calls.map((c) => [c.url, c.auth]),
		[
			[RELEASES_API, 'Bearer made-up-token'],
			['https://github.com/dl/2.1.0', undefined],
		],
	);
});

test('stars and forks, or null when they cannot be read', async () => {
	const ok = async () => new Response('{"stargazers_count":3,"forks_count":0}');
	assert.deepEqual(await loadRepoCounts({}, ok, quiet), { stars: 3, forks: 0 });
	for (const bad of [
		async () => new Response('', { status: 500 }),
		async () => new Response('{"stargazers_count":3}'),
		async () => {
			throw new Error('offline');
		},
	]) {
		assert.equal(await loadRepoCounts({}, bad, quiet), null);
	}
});

test('PROGRESS_LIVE overrides the setting only together with PROGRESS_FILE', () => {
	assert.equal(isProgressLive(false, {}), false);
	assert.equal(isProgressLive(false, { PROGRESS_LIVE: 'true' }), false);
	assert.equal(isProgressLive(false, { PROGRESS_LIVE: 'true', PROGRESS_FILE: 'x' }), true);
	assert.equal(isProgressLive(true, { PROGRESS_LIVE: 'false', PROGRESS_FILE: 'x' }), false);
	assert.equal(isProgressLive(true, { PROGRESS_FILE: 'x' }), true);
});

// ---- view ------------------------------------------------------------------

test('"about every N days" is calculated', () => {
	// 1 January to 31 March 2031 is 89 days over 3 gaps.
	assert.equal(buildView(good()).every, 30);
	const one = good();
	one.releases = one.releases.slice(0, 1);
	assert.equal(buildView(one).every, null);
});

test('only lines for all and free are kept, and links start at 1.6.0', () => {
	const releases = buildView(good()).groups.flatMap((g) => g.releases);
	assert.deepEqual(
		releases.map((r) => [r.version, r.text, r.url !== null]),
		[
			['2.1.0', 'Made-up line for every hub.', true],
			['2.0.1', '', true],
			['1.6.0', 'Made-up line for the free hub. A second made-up line.', true],
			['1.5.9', 'Made-up first line.', false],
		],
	);
});

// ---- deploy check ----------------------------------------------------------

test('the setting is read from site.ts', () => {
	assert.equal(typeof readSetting(readFileSync(join(root, 'src/data/site.ts'), 'utf8')), 'boolean');
	assert.equal(readSetting('	progressLive: true as boolean,'), true);
	assert.throws(() => readSetting('nothing here'), /not found/);
});

/** checkLivePage with a fake clock; `shown(n)` is the version on the page at the nth look. */
function check(shown, { live = true } = {}) {
	let time = 0;
	let looks = 0;
	const releases = github({ '2.1.0': good(), '2.0.1': undefined });
	const fetchFn = async (url, init) =>
		url === RELEASES_API ? releases(url, init) : new Response(`<p data-progress-version="${shown(++looks)}">`);
	const run = checkLivePage({ live, env: {}, fetchFn, now: () => time, sleep: async (ms) => (time += ms), log: quiet });
	return { run, looks: () => looks, time: () => time };
}

test('check: off passes and says so, without a call', async () => {
	const c = check(() => '2.1.0', { live: false });
	assert.match(await c.run, /page is off/);
	assert.equal(c.looks(), 0);
});

test('check: waits out the page cache, then passes', async () => {
	const c = check((n) => (n < 5 ? '2.0.1' : '2.1.0'));
	assert.match(await c.run, /latest release, 2\.1\.0/);
	assert.equal(c.looks(), 5);
});

test('check: fails when the page is still behind after 10 minutes', async () => {
	const c = check(() => '2.0.1');
	await assert.rejects(c.run, /shows 2\.0\.1, the latest release is 2\.1\.0/);
	assert.equal(WAIT_MS, 600_000);
	assert.ok(c.time() >= WAIT_MS);
});

// ---- built site ------------------------------------------------------------

const TOKEN = 'made-up-token-for-the-leak-check';

function buildSite(env) {
	const out = mkdtempSync(join(tmpdir(), 'progress-'));
	const stub = pathToFileURL(fixture('progress-github-stub.mjs')).href;
	const run = spawnSync(process.execPath, ['--import', stub, 'node_modules/astro/astro.js', 'build', '--outDir', out], {
		cwd: root,
		env: {
			...process.env,
			TESTED_SETUPS_FILE: fixture('tested-setups.json'),
			INTEGRATIONS_FILE: fixture('integrations.json'),
			PROGRESS_FILE: fixture('progress.json'),
			PROGRESS_LIVE: 'true',
			GITHUB_TOKEN: TOKEN,
			...env,
		},
		encoding: 'utf8',
	});
	const read = (path) => readFileSync(join(out, path), 'utf8');
	const files = () =>
		readdirSync(out, { recursive: true, withFileTypes: true })
			.filter((f) => f.isFile())
			.map((f) => readFileSync(join(f.parentPath, f.name), 'utf8'));
	return { out, run, read, files, clean: () => rmSync(out, { recursive: true, force: true }) };
}

const text = (html) =>
	html
		.replace(/<(style|script)[\s\S]*?<\/\1>/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/ ([.,])/g, '$1');

test('page on: figures as in the file, menu link, sitemap entry and no token', () => {
	const site = buildSite({});
	try {
		assert.equal(site.run.status, 0, site.run.stdout + site.run.stderr);
		const html = site.read('progress/index.html');
		const page = text(html);
		for (const wanted of [
			'Updated with each release. Counted up to version 2.1.0, 31 March 2031.',
			'4 releases since 1 January. That is one about every 30 days.',
			'1,111 since January 2031 Our own count, from a private repository',
			'77 since January 2031 Our own count, from a private repository',
			'Of the 77 closed tickets, 70 were finished and 7 were dropped.',
			'Stars 4,321 Forks 1,234',
			'No change for the free hub.',
		]) {
			assert.ok(page.includes(wanted), wanted);
		}
		assert.match(page, /As of \d{1,2} [A-Z][a-z]+ \d{4}, updated daily/);
		assert.doesNotMatch(page, /paid hubs|Ops only|graph hubs/);
		assert.match(html, /data-progress-version="2\.1\.0"/);
		assert.match(html, /releases\/tag\/v1\.6\.0"/);
		assert.doesNotMatch(html, /releases\/tag\/v1\.5\.9/);
		assert.match(site.read('index.html'), /href="\/progress\/"[^>]*>Progress/);
		assert.match(site.read('sitemap-0.xml'), /agistra\.dev\/progress\//);
		assert.ok(!site.files().some((f) => f.includes(TOKEN)), 'the token is in a built file');
		assert.ok(!(site.run.stdout + site.run.stderr).includes(TOKEN), 'the token is in the log');
	} finally {
		site.clean();
	}
});

test('page off: no route, no menu link, no sitemap entry', () => {
	const site = buildSite({ PROGRESS_LIVE: 'false', PROGRESS_FILE: fixture('no-such.json') });
	try {
		assert.equal(site.run.status, 0, site.run.stdout + site.run.stderr);
		assert.ok(!existsSync(join(site.out, 'progress')));
		assert.doesNotMatch(site.read('index.html'), /\/progress\//);
		assert.doesNotMatch(site.read('sitemap-0.xml'), /progress/);
	} finally {
		site.clean();
	}
});

test('stars missing: numbers and date line gone, link stays, build passes', () => {
	const site = buildSite({ STUB_REPO: 'fail' });
	try {
		assert.equal(site.run.status, 0, site.run.stdout + site.run.stderr);
		const page = text(site.read('progress/index.html'));
		assert.doesNotMatch(page, /Stars \d|Forks \d|As of /);
		assert.ok(page.includes('View the source'));
		assert.ok(!(site.run.stdout + site.run.stderr).includes(TOKEN), 'the token is in the log');
	} finally {
		site.clean();
	}
});

test('page on with an invalid file: the build fails', () => {
	const dir = mkdtempSync(join(tmpdir(), 'progress-bad-'));
	const file = join(dir, 'progress.json');
	writeFileSync(file, '{"schema":1}');
	const site = buildSite({ PROGRESS_FILE: file });
	try {
		assert.notEqual(site.run.status, 0);
		assert.match(site.run.stdout + site.run.stderr, /progress: the file\.version is missing/);
	} finally {
		site.clean();
		rmSync(dir, { recursive: true, force: true });
	}
});
