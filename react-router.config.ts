import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

export default {
	// Config options...
	// Server-side render by default, to enable SPA mode set this to `false`
	ssr: true,
	presets: [vercelPreset()],
	// Embed route manifest in initial HTML to skip a round-trip fetching it before first navigation
	routeDiscovery: { mode: "initial" },
} satisfies Config;
