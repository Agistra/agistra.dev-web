// The deploy workflow's last job: does the live /progress/ page show the latest release?
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LIVE_PAGE_URL, listReleases } from '../src/data/progress.mjs';

/** GitHub Pages serves a page from cache for up to 10 minutes. */
export const WAIT_MS = 10 * 60_000;
const PAUSE_MS = 30_000;

/** The progressLive value written in src/data/site.ts. */
export function readSetting(source) {
	const found = /^\s*progressLive:\s*(true|false)\b/m.exec(source);
	if (!found) throw new Error('progressLive was not found in src/data/site.ts');
	return found[1] === 'true';
}

/** Resolves with a message when the page is right or off; throws when it stays wrong for WAIT_MS. */
export async function checkLivePage({
	live,
	env = process.env,
	fetchFn = globalThis.fetch,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	now = Date.now,
	log = console.log,
}) {
	if (!live) return 'The Progress page is off. Nothing to check.';
	const deadline = now() + WAIT_MS;
	for (;;) {
		let problem;
		try {
			const [latest] = await listReleases(env, fetchFn);
			if (!latest) throw new Error('there is no public release');
			const res = await fetchFn(LIVE_PAGE_URL, { signal: AbortSignal.timeout(20_000) });
			if (!res.ok) throw new Error(`the page answered HTTP ${res.status}`);
			const shown = /data-progress-version="([^"]*)"/.exec(await res.text())?.[1];
			if (shown === latest.version) return `The Progress page shows the latest release, ${shown}.`;
			problem = `the page shows ${shown ?? 'no version'}, the latest release is ${latest.version}`;
		} catch (err) {
			problem = err.message;
		}
		if (now() >= deadline) throw new Error(`Progress page check failed: ${problem}.`);
		log(`Not yet: ${problem}. Trying again.`);
		await sleep(PAUSE_MS);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const source = readFileSync(new URL('../src/data/site.ts', import.meta.url), 'utf8');
	try {
		console.log(await checkLivePage({ live: readSetting(source) }));
	} catch (err) {
		console.error(`::error::${err.message}`);
		process.exitCode = 1;
	}
}
