import { defineConfig } from "vitest/config";

// Vite/Vitest walk up parent directories for a config file when one isn't
// found here. Without this, `npm --prefix bench test` picks up the root's
// vitest.config.ts — which imports vite-tsconfig-paths, a dependency that
// only exists in the root's node_modules, not bench's own. That works by
// accident locally (root node_modules is still on disk) and fails in CI's
// bench job, which never installs the root package.
export default defineConfig({});
