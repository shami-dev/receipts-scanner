import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
	plugins: [tailwindcss(), reactRouter(), tsconfigPaths()],
	// One React instance, whatever a dependency brings along: two of them are an
	// "Invalid hook call".
	resolve: {
		dedupe: ["react", "react-dom"],
	},
});
