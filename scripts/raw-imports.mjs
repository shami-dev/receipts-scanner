import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

/**
 * Lets a script import app code that loads a file as text (`./prompt.md?raw`).
 * Vite does that for the app; plain Node doesn't know what `?raw` means.
 *
 * Preload it: `tsx --import ./scripts/raw-imports.mjs scripts/<name>.ts`.
 */
registerHooks({
	load(url, context, nextLoad) {
		const file = new URL(url);
		if (file.search !== "?raw") return nextLoad(url, context);
		file.search = "";
		const text = JSON.stringify(readFileSync(file, "utf8"));
		return {
			format: "module",
			shortCircuit: true,
			source: `export default ${text};`,
		};
	},
});
