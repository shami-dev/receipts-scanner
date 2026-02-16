import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

export default {
	// Config options...
	// Server-side render by default, to enable SPA mode set this to `false`
	ssr: true,
	presets: [vercelPreset()],
	// Embed route manifest in initial HTML to avoid 20K+ /__manifest requests on Netlify
	routeDiscovery: { mode: "initial" },
} satisfies Config;
