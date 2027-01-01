import { defineConfig } from "@playwright/test";

const port = process.env.E2E_PORT ?? "5199";

/**
 * The end-to-end tests: the built app in a real browser, as a phone and as a
 * computer. See `e2e/README.md`. They end in `.e2e.ts`, which Vitest passes by.
 */
export default defineConfig({
	testDir: "e2e",
	testMatch: "*.e2e.ts",
	outputDir: "e2e/.data/results",
	fullyParallel: true,
	workers: 4,
	timeout: 30_000,
	expect: { timeout: 8_000 },
	forbidOnly: Boolean(process.env.CI),
	reporter: process.env.CI ? [["github"], ["list"]] : "list",
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		actionTimeout: 8_000,
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "phone",
			use: {
				viewport: { width: 393, height: 740 },
				isMobile: true,
				hasTouch: true,
			},
		},
		{ name: "computer", use: { viewport: { width: 1280, height: 850 } } },
	],
	webServer: {
		command: "node --import tsx e2e/start.ts",
		url: `http://127.0.0.1:${port}/login`,
		gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
	},
});
