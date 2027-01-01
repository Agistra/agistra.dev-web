// Build-time loader for the /progress/ page.
//
// Reads the `progress.json` asset that Release Publish attaches to a public
// Agistra/agistra.dev release: totals, months and one line or more per release.
// The newest release with a valid file is used. There is no committed copy to
// fall back on: if no release has a valid file, the build fails and GitHub Pages
// keeps serving the previous deploy.
//
// Kept as .mjs (like tested-setups.mjs) so `node --test` can import it on the
// Node version CI uses, without a TypeScript loader.

import { readFile } from 'node:fs/promises';

export const ASSET_NAME = 'progress.json';
export const REPO_API = 'https://api.github.com/repos/Agistra/agistra.dev';
export const RELEASES_API = `${REPO_API}/releases?per_page=30`;
export const LIVE_PAGE_URL = 'https://agistra.dev/progress/';
/** Releases before this one have no public download, so no page to link to. */
export const FIRST_DOWNLOAD = '1.6.0';

const SCHEMA = 1;
const TIME_ZONE = 'Australia/Sydney';
const TIERS = ['all', 'free', 'sub-ops', 'ops', 'sub-ops-graph'];
const LISTED_TIERS = ['all', 'free'];
const SEMVER = /^\d+\.\d+\.\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June',
	'July', 'August', 'September', 'October', 'November', 'December',
];
const STRIP_MONTHS = 12;
const CHART_HEIGHT = 150;
const DAY = 86_400_000;

const fail = (msg) => {
	throw new Error(`progress: ${msg}`);
};

/**
 * Whether the page is built. `setting` is SITE.progressLive. For tests and previews,
 * PROGRESS_LIVE=true|false overrides it, but only together with PROGRESS_FILE, which
 * the deploy workflow never sets.
 */
export function isProgressLive(setting, env = process.env) {
	if (env.PROGRESS_FILE && (env.PROGRESS_LIVE === 'true' || env.PROGRESS_LIVE === 'false')) {
		return env.PROGRESS_LIVE === 'true';
	}
	return setting;
}

// ---- shape -----------------------------------------------------------------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isDate = (v) => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v));

function exactKeys(value, keys, at) {
	if (!isObject(value)) fail(`${at} is not an object.`);
	for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${at} has an unknown field "${key}".`);
	for (const key of keys) if (!(key in value)) fail(`${at}.${key} is missing.`);
}

function checkMonths(months, total, at) {
	if (!isObject(months) || Object.entries(months).some(([m, n]) => !MONTH.test(m) || !isCount(n))) {
		fail(`${at}.months must map YYYY-MM to a count.`);
	}
	const sum = Object.values(months).reduce((s, n) => s + n, 0);
	if (sum !== total) fail(`${at}.months add up to ${sum}, not ${total}.`);
}

/** Validate the shape of progress.json. Returns the data, or throws with a clear message. */
export function validateProgress(data) {
	exactKeys(data, ['schema', 'version', 'releasedAt', 'timeZone', 'commits', 'tickets', 'releases'], 'the file');
	const { schema, version, releasedAt, timeZone, commits, tickets, releases } = data;
	if (schema !== SCHEMA) fail(`schema must be ${SCHEMA}.`);
	if (!SEMVER.test(version)) fail('"version" must be X.Y.Z.');
	if (!DATE_TIME.test(releasedAt) || Number.isNaN(Date.parse(releasedAt))) fail('"releasedAt" is not a date and time.');
	if (timeZone !== TIME_ZONE) fail(`"timeZone" must be ${TIME_ZONE}.`);

	exactKeys(commits, ['total', 'months'], 'commits');
	if (!isCount(commits.total)) fail('commits.total must be a count.');
	checkMonths(commits.months, commits.total, 'commits');

	exactKeys(tickets, ['closed', 'finished', 'dropped', 'months'], 'tickets');
	for (const key of ['closed', 'finished', 'dropped']) {
		if (!isCount(tickets[key])) fail(`tickets.${key} must be a count.`);
	}
	if (tickets.finished + tickets.dropped !== tickets.closed) fail('tickets finished and dropped do not add up to closed.');
	checkMonths(tickets.months, tickets.closed, 'tickets');

	if (!Array.isArray(releases) || releases.length === 0) fail('"releases" must be a non-empty array.');
	releases.forEach((r, i) => {
		const at = `releases[${i}]`;
		exactKeys(r, ['version', 'date', 'lines'], at);
		if (!SEMVER.test(r.version)) fail(`${at}.version must be X.Y.Z.`);
		if (!isDate(r.date)) fail(`${at}.date must be YYYY-MM-DD.`);
		if (!Array.isArray(r.lines) || r.lines.length === 0) fail(`${at}.lines must be a non-empty array.`);
		r.lines.forEach((line, j) => {
			const where = `${at}.lines[${j}]`;
			exactKeys(line, ['tiers', 'text'], where);
			if (!TIERS.includes(line.tiers)) fail(`${where}.tiers "${line.tiers}" is not one of ${TIERS.join(', ')}.`);
			if (typeof line.text !== 'string' || line.text.trim() === '') fail(`${where}.text must be a non-empty string.`);
		});
	});
	if (releases[0].version !== version) fail(`the newest release is not ${version}.`);
	return data;
}

function parseProgress(text, source) {
	let json;
	try {
		json = JSON.parse(text);
	} catch (err) {
		fail(`${source} is not valid JSON: ${err.message}`);
	}
	try {
		return validateProgress(json);
	} catch (err) {
		throw new Error(`${err.message} (source: ${source})`);
	}
}

// ---- GitHub ----------------------------------------------------------------

/** GET a URL. The run's token goes to api.github.com only, never to a download. */
async function get(url, env, fetchFn) {
	const headers = { 'User-Agent': 'agistra.dev-web' };
	if (url.startsWith('https://api.github.com/')) {
		headers.Accept = 'application/vnd.github+json';
		if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
	}
	const res = await fetchFn(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res;
}

const parts = (v) => v.split('.').map(Number);
export function compareVersions(a, b) {
	const x = parts(a);
	const y = parts(b);
	return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Public vX.Y.Z releases, newest version first. */
export async function listReleases(env = process.env, fetchFn = globalThis.fetch) {
	const list = await (await get(RELEASES_API, env, fetchFn)).json();
	if (!Array.isArray(list)) throw new Error('the release list is not an array');
	return list
		.filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
		.map((r) => ({ version: r.tag_name.slice(1), assets: r.assets ?? [] }))
		.sort((a, b) => compareVersions(b.version, a.version));
}

/** The data: from PROGRESS_FILE when set, otherwise from the newest public release with a valid file. */
export async function loadProgress(env = process.env, fetchFn = globalThis.fetch, warn = console.warn) {
	const file = env.PROGRESS_FILE;
	if (file) {
		let text;
		try {
			text = await readFile(file, 'utf8');
		} catch (err) {
			fail(`could not read ${file}: ${err.message}`);
		}
		return parseProgress(text, file);
	}

	let releases;
	try {
		releases = await listReleases(env, fetchFn);
	} catch (err) {
		fail(`could not list the releases: ${err.message}. The build stops here; there is no fallback copy.`);
	}
	for (const { version, assets } of releases) {
		try {
			const asset = assets.find((a) => a.name === ASSET_NAME);
			if (!asset) throw new Error(`no ${ASSET_NAME}`);
			const text = await (await get(asset.browser_download_url, env, fetchFn)).text();
			const data = parseProgress(text, `v${version} ${ASSET_NAME}`);
			if (data.version !== version) throw new Error(`the file is for ${data.version}`);
			return data;
		} catch (err) {
			warn(`progress: release ${version} skipped: ${err.message}`);
		}
	}
	return fail(`no public release has a valid ${ASSET_NAME}. The build stops here; there is no fallback copy.`);
}

/** Stars and forks of the public repository, or null when they can't be read. */
export async function loadRepoCounts(env = process.env, fetchFn = globalThis.fetch, warn = console.warn) {
	try {
		const repo = await (await get(REPO_API, env, fetchFn)).json();
		const { stargazers_count: stars, forks_count: forks } = repo;
		if (!isCount(stars) || !isCount(forks)) throw new Error('the counts are missing');
		return { stars, forks };
	} catch (err) {
		warn(`progress: stars and forks left out: ${err.message}`);
		return null;
	}
}

// ---- view ------------------------------------------------------------------

const monthName = (month) => MONTHS[Number(month.slice(5, 7)) - 1];
const day = (date) => Number(date.slice(8, 10));
/** "30 December 2026" */
export const longDate = (date) => `${day(date)} ${monthName(date)} ${date.slice(0, 4)}`;
/** "30 December", with the year only when it differs from `year`. */
const dayMonth = (date, year) => (date.slice(0, 4) === year ? `${day(date)} ${monthName(date)}` : longDate(date));
/** Today's date in a time zone, as YYYY-MM-DD. */
export const dateIn = (timeZone, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);

/** One column per month in the file; the tallest is CHART_HEIGHT pixels. */
function columns(months) {
	const entries = Object.entries(months).sort(([a], [b]) => a.localeCompare(b));
	const max = Math.max(1, ...entries.map(([, n]) => n));
	return entries.map(([month, count]) => ({
		month,
		count,
		label: monthName(month).slice(0, 3),
		title: `${monthName(month)} ${month.slice(0, 4)}: ${count}`,
		height: count === 0 ? 0 : Math.max(1, Math.round((count / max) * CHART_HEIGHT)),
	}));
}

/**
 * The dots on the release line, for the latest STRIP_MONTHS months.
 * @param {{ version: string, date: string }[]} releases newest first
 */
function strip(releases) {
	const last = releases[0].date;
	const monthIndex = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
	const first = Math.max(monthIndex(releases.at(-1).date), monthIndex(last) - STRIP_MONTHS + 1);
	const startOf = (i) => Date.UTC(Math.floor(i / 12), i % 12, 1);
	const start = startOf(first);
	const days = (startOf(monthIndex(last) + 1) - start) / DAY;
	const shown = releases.filter((r) => monthIndex(r.date) >= first);
	const percent = (n) => `${((n / days) * 100).toFixed(2)}%`;
	/** @type {{ label: string, name: string, count: number, left: string, width: string }[]} */
	const ticks = [];
	for (let i = first; i <= monthIndex(last); i++) {
		ticks.push({
			label: MONTHS[i % 12].slice(0, 3),
			name: MONTHS[i % 12],
			count: shown.filter((r) => monthIndex(r.date) === i).length,
			left: percent((startOf(i) - start) / DAY),
			width: percent((startOf(i + 1) - startOf(i)) / DAY),
		});
	}
	return {
		ticks,
		dots: shown.map((r) => ({
			left: percent((Date.parse(r.date) - start) / DAY + 0.5),
			big: r.version.endsWith('.0'),
			title: `${r.version}, ${dayMonth(r.date, last.slice(0, 4))}`,
		})),
		label: `${shown.length} releases from ${ticks[0].name} to ${ticks.at(-1).name}: ${ticks
			.map((t) => `${t.count} in ${t.name}`)
			.join(', ')}`,
	};
}

/** Everything the page shows that comes from progress.json. Pure; no I/O. */
export function buildView(data) {
	const { releases, commits, tickets } = data;
	const newest = releases[0].date;
	const year = newest.slice(0, 4);
	const oldest = releases.at(-1).date;
	const every =
		releases.length > 1
			? Math.max(1, Math.round((Date.parse(newest) - Date.parse(oldest)) / DAY / (releases.length - 1)))
			: null;

	/** @type {{ month: string, title: string, releases: { version: string, date: string, shortDate: string, text: string, url: string | null }[] }[]} */
	const groups = [];
	for (const r of releases) {
		const month = r.date.slice(0, 7);
		if (groups.at(-1)?.month !== month) {
			const name = monthName(r.date);
			groups.push({ month, title: r.date.slice(0, 4) === year ? name : `${name} ${r.date.slice(0, 4)}`, releases: [] });
		}
		const text = r.lines
			.filter((l) => LISTED_TIERS.includes(l.tiers))
			.map((l) => l.text.trim())
			.join(' ');
		groups.at(-1).releases.push({
			version: r.version,
			date: r.date,
			shortDate: `${day(r.date)} ${monthName(r.date).slice(0, 3)}`,
			text,
			url:
				compareVersions(r.version, FIRST_DOWNLOAD) >= 0
					? `https://github.com/Agistra/agistra.dev/releases/tag/v${r.version}`
					: null,
		});
	}

	const since = (months) => {
		const first = Object.keys(months).sort()[0];
		return first ? `${monthName(first)} ${first.slice(0, 4)}` : null;
	};
	const countedTo = data.releasedAt.slice(0, 10);

	return {
		version: data.version,
		countedTo,
		countedToText: longDate(countedTo),
		releaseCount: releases.length,
		firstRelease: dayMonth(oldest, year),
		every,
		strip: strip(releases),
		commits: { total: commits.total, since: since(commits.months), columns: columns(commits.months) },
		tickets: {
			closed: tickets.closed,
			finished: tickets.finished,
			dropped: tickets.dropped,
			since: since(tickets.months),
			columns: columns(tickets.months),
		},
		groups,
	};
}
