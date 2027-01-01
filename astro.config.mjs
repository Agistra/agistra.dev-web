import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import mdx from '@astrojs/mdx';
import { SITE } from './src/data/site';
import { isProgressLive } from './src/data/progress.mjs';

// With no route added there is no /progress/ page, CSS, sitemap entry or fetch.
const progressPage = {
	name: 'progress-page',
	hooks: {
		'astro:config:setup': ({ injectRoute }) => {
			if (isProgressLive(SITE.progressLive)) {
				injectRoute({ pattern: '/progress', entrypoint: './src/pages/progress/_page.astro', prerender: true });
			}
		},
	},
};

// https://astro.build/config
export default defineConfig({
	// Custom domain wiring: `agistra.dev` resolves via CNAME to GitHub Pages.
	// No base path needed for apex domain — everything serves from root.
	site: 'https://agistra.dev',
	// MDX lets the docs collection embed interactive React islands inline with prose.
	// The pinned integration version remains compatible with Astro 4.
	integrations: [react(), sitemap(), mdx(), progressPage],
	// The old Quickstart page became the Install guide; keep the old address working.
	redirects: { '/docs/quickstart': '/docs/install/' },
	output: 'static',
	// "css-variables" lets the code-block colours follow the active theme (see global.css).
	markdown: { shikiConfig: { theme: 'css-variables' } },
});
