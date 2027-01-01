import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
	plugins: [tailwindcss(), reactRouter(), tsconfigPaths()],
	// The same in the code for the browser and for the server: see
	// `app/lib/app-version.ts`.
	define: {
		__APP_VERSION__: JSON.stringify(
			process.env.VERCEL_GIT_COMMIT_SHA ?? "built-locally",
		),
	},
	// One React instance, whatever a dependency brings along: two of them are an
	// "Invalid hook call".
	resolve: {
		dedupe: ["react", "react-dom"],
	},
});
