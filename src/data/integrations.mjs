// Build-time loader for the Integrations section on the home page (task_10).
//
// Reads the `integrations.json` asset that Release Publish attaches to each
// public Agistra/agistra.dev release, the same way tested-setups.mjs reads
// `tested-setups.json`. There is no committed copy to fall back on: if the file
// cannot be fetched or has an unexpected shape, the build fails and GitHub
// Pages keeps serving the previous deploy. The daily rebuild in deploy.yml
// picks up a new release.
//
// What is shown comes from the file, never from this code: the free tier is
// the entries that carry a `dev` mark in `tiers`. Names, counts and text are
// not written here. The file's text is passed through unchanged.
//
// Kept as .mjs (like tested-setups.mjs) so `node --test` can import it.

import { readFile } from 'node:fs/promises';

export const INTEGRATIONS_URL =
	'https://github.com/Agistra/agistra.dev/releases/latest/download/integrations.json';

/** The tier key in `tiers` that stands for the free hub. */
export const FREE_TIER = 'dev';

/** Marks the file may give a tier. Anything else on a free entry fails the build. */
export const MARKS = ['built-in', 'optional', 'add-on'];

/** Free-tier marks that are shown. An 'add-on' is a paid purchase, never a free entry, so it is never shown. */
export const SHOWN_MARKS = ['built-in', 'optional'];

/** Entry groups the file uses today. Any other group on a free entry fails the build. */
export const GROUPS = ['service', 'works-in', 'feature'];

/**
 * A `feature` entry is not an outside service. It is shown only when the free
 * tier marks it with one of these marks (an opt-in feature that sends data out).
 */
export const FEATURE_MARKS_SHOWN = ['optional'];

/**
 * Comparison link. Held: agistra.ai does not have its tier comparison table live yet.
 * Set COMPARE_LINK_LIVE to true once it is; until then the section has no link to it.
 */
export const COMPARE_LINK_LIVE = false;
export const COMPARE_LINK = {
	text: 'Compare every tier on agistra.ai',
	href: 'https://agistra.ai/pricing/#compare',
};

const fail = (msg) => {
	throw new Error(`integrations: ${msg}`);
};

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Validate the shape of integrations.json. Returns the data, or throws with a clear message.
 * Fields this code does not know are ignored. Only free entries are checked in full:
 * what the file says about paid entries is never read.
 */
export function validateIntegrations(data) {
	if (!isObject(data)) fail('the file is not a JSON object.');
	if (!Array.isArray(data.entries) || data.entries.length === 0) fail('"entries" must be a non-empty array.');
	data.entries.forEach((e, i) => {
		const at = `entries[${i}]`;
		if (!isObject(e)) fail(`${at} is not an object.`);
		if (!isText(e.id)) fail(`${at}.id must be a non-empty string.`);
		if (!isObject(e.tiers)) fail(`${at}.tiers must be an object.`);
		if (e.tiers[FREE_TIER] === undefined) return;
		const mark = e.tiers[FREE_TIER];
		if (!MARKS.includes(mark)) fail(`${at}.tiers.${FREE_TIER} "${mark}" is not one of ${MARKS.join(', ')}.`);
		if (!GROUPS.includes(e.group)) fail(`${at}.group "${e.group}" is not one of ${GROUPS.join(', ')}.`);
		for (const key of ['name', 'purpose', 'enable']) {
			if (!isText(e[key])) fail(`${at}.${key} must be a non-empty string.`);
		}
		if (e.docs !== undefined && typeof e.docs !== 'string') fail(`${at}.docs must be a string.`);
	});
	return data;
}

/** The link for a `docs` value: the URL when it is an http(s) URL, otherwise null. Never throws. */
export function safeHref(docs) {
	if (typeof docs !== 'string') return null;
	try {
		const url = new URL(docs.trim());
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
}

/**
 * Pick the free entries to show, in the file's order. Pure; no I/O.
 *  - the entry has a `dev` mark that is in SHOWN_MARKS;
 *  - services and tools it runs in are shown; a feature only with a FEATURE_MARKS_SHOWN mark.
 * Returns { services, worksIn }. Each row: { name, purpose, enable, href }.
 */
export function buildIntegrations(data) {
	const rows = { services: [], worksIn: [] };
	for (const e of data.entries) {
		const mark = e.tiers[FREE_TIER];
		if (mark === undefined || !SHOWN_MARKS.includes(mark)) continue;
		if (e.group === 'feature' && !FEATURE_MARKS_SHOWN.includes(mark)) continue;
		const row = { name: e.name, purpose: e.purpose, enable: e.enable, href: safeHref(e.docs) };
		(e.group === 'works-in' ? rows.worksIn : rows.services).push(row);
	}
	return rows;
}

/** Split text into plain and `code` parts so the page can show code spans without parsing HTML. */
export function splitCode(text) {
	return text
		.split(/(`[^`]+`)/)
		.filter((part) => part !== '')
		.map((part) => (/^`[^`]+`$/.test(part) ? { code: true, text: part.slice(1, -1) } : { code: false, text: part }));
}

/** The comparison link, or null while it is held. INTEGRATIONS_COMPARE_LINK=off|on overrides the constant (tests). */
export function compareLink(env = process.env) {
	const override = env.INTEGRATIONS_COMPARE_LINK;
	const live = override === 'off' ? false : override === 'on' ? true : COMPARE_LINK_LIVE;
	return live ? COMPARE_LINK : null;
}

/** Read and validate the data: from INTEGRATIONS_FILE when set, otherwise from the latest public release. */
export async function loadIntegrations(env = process.env, fetchFn = globalThis.fetch) {
	const file = env.INTEGRATIONS_FILE;
	const source = file || INTEGRATIONS_URL;
	let text;
	try {
		if (file) {
			text = await readFile(file, 'utf8');
		} else {
			const res = await fetchFn(INTEGRATIONS_URL, { redirect: 'follow' });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			text = await res.text();
		}
	} catch (err) {
		fail(`could not read ${source}: ${err.message}. The build stops here; there is no fallback copy.`);
	}
	let json;
	try {
		json = JSON.parse(text);
	} catch (err) {
		fail(`${source} is not valid JSON: ${err.message}`);
	}
	let rows;
	try {
		validateIntegrations(json);
		rows = buildIntegrations(json);
		if (rows.services.length + rows.worksIn.length === 0) fail('the file has no free-tier entries.');
	} catch (err) {
		throw new Error(`${err.message} (source: ${source})`);
	}
	return rows;
}
