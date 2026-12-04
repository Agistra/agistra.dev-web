// Run after `npm run build` (npm run test:dist). Checks the built docs pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const page = (p) => readFileSync(new URL(`../dist/${p}`, import.meta.url), 'utf8');

test('docs index lists the five pages in order', () => {
	const html = page('docs/index.html');
	const hrefs = [...html.matchAll(/class="docs__link[^"]*" href="([^"]+)"/g)].map((m) => m[1]);
	assert.deepEqual(hrefs, [
		'/docs/install/',
		'/docs/set-up/',
		'/docs/first-project/',
		'/docs/customising/',
		'/docs/update-and-troubleshooting/',
	]);
});

test('each guide page is built', () => {
	for (const slug of ['install', 'set-up', 'first-project', 'customising', 'update-and-troubleshooting']) {
		assert.ok(existsSync(new URL(`../dist/docs/${slug}/index.html`, import.meta.url)), slug);
	}
});

test('/docs/quickstart/ redirects to Install instead of 404', () => {
	const html = page('docs/quickstart/index.html');
	assert.match(html, /url=https:\/\/agistra\.dev\/docs\/install\//);
});
