import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [tsconfigPaths()],
	test: {
		// Only the globally required key. Deliberately nothing feature-scoped:
		// if a missing OPENAI_API_KEY or CLOUDINARY_* could break module
		// initialisation again, these tests would stop importing.
		env: {
			BETTER_AUTH_SECRET: "test-secret",
		},
	},
});
