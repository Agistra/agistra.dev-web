// Build-time loader for the /tested-setups/ page (ADR-075, task_15).
//
// Reads the `tested-setups.json` asset that Release Publish attaches to each
// public Agistra/agistra.dev release. There is deliberately no committed copy
// to fall back on: if the file cannot be fetched or is invalid, the build
// fails and GitHub Pages keeps serving the previous deploy.
//
// Kept as .mjs (like install-prompt.mjs) so `node --test` can import it on the
// Node version CI uses, without a TypeScript loader.

import { readFile } from 'node:fs/promises';

export const TESTED_SETUPS_URL =
	'https://github.com/Agistra/agistra.dev/releases/latest/download/tested-setups.json';

/** A setup stays on the page while its newest passing release is among this many latest releases. */
export const RECENT_RELEASE_COUNT = 3;

/** Only free-tier records are listed on agistra.dev. */
export const LISTED_TIERS = ['dev', 'dev:graph'];

const TOOLS = ['claude-code', 'codex', 'cursor', 'copilot', 'none'];
const RAN = ['hub-commands', 'live-agent', 'ai-install', 'manual'];
const TIERS = ['dev', 'dev:graph', 'dev:sub', 'dev:sub:graph', 'ops'];

export const TOOL_LABELS = {
	'claude-code': 'Claude Code',
	codex: 'Codex',
	cursor: 'Cursor',
	copilot: 'GitHub Copilot',
	none: 'No agent (hub commands)',
};

export const RAN_LABELS = {
	'hub-commands': 'Hub commands',
	'live-agent': 'Live agent session',
	'ai-install': 'AI install',
	manual: 'Manual run',
};

const fail = (msg) => {
	throw new Error(`tested-setups: ${msg}`);
};

const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** Validate the shape of tested-setups.json. Returns the data, or throws with a clear message. */
export function validateTestedSetups(data) {
	if (data === null || typeof data !== 'object' || Array.isArray(data)) fail('the file is not a JSON object.');
	if (!Array.isArray(data.releases) || data.releases.length === 0 || !data.releases.every(isText)) {
		fail('"releases" must be a non-empty array of version strings.');
	}
	if (!Array.isArray(data.records)) fail('"records" must be an array.');
	data.records.forEach((r, i) => {
		const at = `records[${i}]`;
		if (r === null || typeof r !== 'object' || Array.isArray(r)) fail(`${at} is not an object.`);
		for (const key of ['release', 'date', 'os', 'osVersion', 'result']) {
			if (!isText(r[key])) fail(`${at}.${key} must be a non-empty string.`);
		}
		if (!/^\d{4}-\d{2}-\d{2}/.test(r.date)) fail(`${at}.date must start with YYYY-MM-DD.`);
		if (!TOOLS.includes(r.tool)) fail(`${at}.tool "${r.tool}" is not one of ${TOOLS.join(', ')}.`);
		if (!RAN.includes(r.ran)) fail(`${at}.ran "${r.ran}" is not one of ${RAN.join(', ')}.`);
		if (!TIERS.includes(r.tier)) fail(`${at}.tier "${r.tier}" is not one of ${TIERS.join(', ')}.`);
		if (r.toolVersion !== undefined && typeof r.toolVersion !== 'string') fail(`${at}.toolVersion must be a string.`);
	});
	return data;
}

/**
 * Turn the validated data into table rows. Pure; no I/O.
 *  1. keep passing records on the listed tiers
 *  2. group by tool + OS + OS version + tier + what ran, keep the newest release of each group
 *  3. drop groups whose newest release is not among the first RECENT_RELEASE_COUNT of `releases`
 */
export function buildRows(data) {
	const rank = (release) => {
		const i = data.releases.indexOf(release);
		return i === -1 ? Infinity : i; // unknown release counts as older than every known one
	};
	const newest = new Map();
	for (const r of data.records) {
		if (r.result !== 'pass' || !LISTED_TIERS.includes(r.tier)) continue;
		const key = [r.tool, r.os, r.osVersion, r.tier, r.ran].join('\u0000');
		const cur = newest.get(key);
		const better =
			!cur || rank(r.release) < rank(cur.release) || (r.release === cur.release && r.date > cur.date);
		if (better) newest.set(key, r);
	}
	const recent = new Set(data.releases.slice(0, RECENT_RELEASE_COUNT));
	return [...newest.values()]
		.filter((r) => recent.has(r.release))
		.sort(
			(a, b) =>
				rank(a.release) - rank(b.release) ||
				TOOLS.indexOf(a.tool) - TOOLS.indexOf(b.tool) ||
				a.os.localeCompare(b.os) ||
				a.osVersion.localeCompare(b.osVersion) ||
				a.tier.localeCompare(b.tier) ||
				a.ran.localeCompare(b.ran),
		)
		.map((r) => ({
			tool: r.tool,
			toolLabel: r.tool === 'none' || !r.toolVersion ? TOOL_LABELS[r.tool] : `${TOOL_LABELS[r.tool]} ${r.toolVersion}`,
			os: `${r.os} ${r.osVersion}`,
			tier: r.tier,
			ran: RAN_LABELS[r.ran],
			release: r.release,
			date: r.date.slice(0, 10),
		}));
}

/** Read and validate the data: from TESTED_SETUPS_FILE when set, otherwise from the latest public release. */
export async function loadTestedSetups(env = process.env, fetchFn = globalThis.fetch) {
	const file = env.TESTED_SETUPS_FILE;
	const source = file || TESTED_SETUPS_URL;
	let text;
	try {
		if (file) {
			text = await readFile(file, 'utf8');
		} else {
			const res = await fetchFn(TESTED_SETUPS_URL, { redirect: 'follow' });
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
	try {
		validateTestedSetups(json);
	} catch (err) {
		throw new Error(`${err.message} (source: ${source})`);
	}
	return { rows: buildRows(json), lastRelease: json.releases[0] };
}
