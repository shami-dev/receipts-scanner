import type { Config } from "@react-router/dev/config";

export default {
	// Config options...
	// Server-side render by default, to enable SPA mode set this to `false`
	ssr: true,
	// Embed route manifest in initial HTML to avoid 20K+ /__manifest requests on Netlify
	routeDiscovery: { mode: "initial" },
} satisfies Config;
