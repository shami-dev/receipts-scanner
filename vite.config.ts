import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

const PHOSPHOR_GLYPH = /@phosphor-icons\/react\/dist\/defs\/\w+\.es\.js$/;
const OTHER_WEIGHT = /^ {2}\[\n {4}"(?!bold")\w+",\n[\s\S]*?^ {2}\],?\n/gm;

/**
 * Phosphor ships every glyph in six weights inside one `Map`, which no bundler
 * can take apart. The app draws only bold (`app/components/icons.tsx`), so the
 * other five are cut from the build.
 */
function boldIconsOnly(): Plugin {
	return {
		name: "bold-icons-only",
		apply: "build",
		transform(code, id) {
			if (!PHOSPHOR_GLYPH.test(id)) return;
			const bold = code.replace(OTHER_WEIGHT, "");
			const weights = bold.match(/"(?:bold|duotone|fill|light|regular|thin)"/g);
			if (weights?.join() !== '"bold"') {
				this.error(
					`Couldn't cut ${id} down to its bold weight. Has Phosphor changed how it writes its glyph files?`,
				);
			}
			return { code: bold, map: null };
		},
	};
}

export default defineConfig({
	plugins: [boldIconsOnly(), tailwindcss(), reactRouter(), tsconfigPaths()],
	// One React instance, whatever a dependency brings along: two of them are an
	// "Invalid hook call".
	resolve: {
		dedupe: ["react", "react-dom"],
	},
});
