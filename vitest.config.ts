import tsconfigPaths from "vite-tsconfig-paths";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [tsconfigPaths()],
	test: {
		// Only the globally required key. Deliberately nothing feature-scoped:
		// if a missing OPENAI_API_KEY or CLOUDINARY_* could break module
		// initialisation again, these tests would stop importing.
		env: {
			BETTER_AUTH_SECRET: "test-secret",
		},
		// bench/ is a standalone nested package with its own deps, tsconfig and
		// test run (`npm --prefix bench test`) — see bench/README.md. Without
		// this it would still get swept up by Vitest's default recursive glob
		// and run twice, against the wrong tsconfig.
		exclude: [...configDefaults.exclude, "bench/**"],
	},
});
