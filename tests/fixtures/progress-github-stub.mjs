// Loaded into a build with `node --import`: answers the repository call with
// made-up counts, or a failure when STUB_REPO=fail. Every other call is refused,
// so these builds need no network.
globalThis.fetch = async (url) => {
	if (String(url) === 'https://api.github.com/repos/Agistra/agistra.dev' && process.env.STUB_REPO !== 'fail') {
		return new Response(JSON.stringify({ stargazers_count: 4321, forks_count: 1234 }));
	}
	return new Response('stubbed', { status: 503 });
};
