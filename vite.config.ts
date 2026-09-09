import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
	plugins: [tailwindcss(), reactRouter(), tsconfigPaths()],
	// react-day-picker pulls a deep tree of date-fns modules; unless all three
	// are pre-bundled in one pass the optimizer keeps re-running and re-hashing
	// React, leaving react-day-picker importing a stale copy — "Invalid hook
	// call". Dedupe keeps a single React instance.
	resolve: {
		dedupe: ["react", "react-dom"],
	},
	optimizeDeps: {
		include: ["react-day-picker", "date-fns", "@date-fns/tz"],
	},
});
