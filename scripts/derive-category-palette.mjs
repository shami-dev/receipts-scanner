/**
 * Derive the `--cat-*` category palette.
 *
 *   node scripts/derive-category-palette.mjs light
 *   node scripts/derive-category-palette.mjs night
 *
 * This is the script behind the numbers in `docs/design-tokens.md` §"Category
 * palette". It is vendored so those numbers are reproducible: adding a
 * category, or moving one category's hue, means re-running it rather than
 * hand-picking a value and hoping.
 *
 * `light` searches hue, lightness and chroma inside each category's semantic
 * window. `night` holds each category within `HUE_SLACK` of its winter hue and
 * re-derives only lightness and chroma against night's ground, so the two
 * themes are one palette rather than two. So: run `light` first, paste its
 * output into `app/app.css` and into `LIGHT` below, then run `night`.
 *
 * A category with a `fixed` colour (Pantry) is not searched in either mode. The
 * others are scored against it.
 *
 * What it optimises: the worst separation over **all pairs**. "By category" is
 * rows ranked by spend (`app/components/dashboard/category-bars.tsx`), so
 * any two categories can sit next to each other from one period to the next and no
 * pair is privileged — the donut this was first written for had a fixed ring
 * order, which made only neighbours binding; that term is gone with it. Each
 * pair scores the worse of CVD ΔE / 6 and normal ΔE / 12, the floor thresholds.
 * Twelve series cannot clear them pairwise — the dataviz skill caps all-pairs
 * forms at about three — so the result is the least-bad arrangement, and the
 * chart carries secondary encoding (labels, glyphs, gaps) for the rest.
 *
 * ΔE is Euclidean distance in OKLab ×100. CVD is simulated with Machado,
 * Oliveira & Fernandes (2009) at severity 1.0, per pair the *worse* of
 * protanopia and deuteranopia. The colour maths and every threshold are taken
 * from the `dataviz` skill's `scripts/validate_palette.js`, which is the tool
 * that has the final say — check a result with it before shipping:
 *
 *   node validate_palette.js "<hexes>" --mode light --surface "#ffffff" --pairs all
 *   node validate_palette.js "<hexes>" --mode dark  --surface "#0f172a" --pairs all
 *
 * Annealing from a random start, so runs differ; it takes a few minutes and the
 * result is a good one, not the optimum. Re-run if a result looks worse than
 * the one recorded in the doc.
 */

const MODE = process.argv[2] === "night" ? "night" : "light";

// The theme's own `base-100`, which is the ground the category chart's panel sits on.
const SURFACE = MODE === "night" ? "#0f172a" : "#ffffff";
// OKLCH lightness band per mode, from the skill (0.43–0.77 light, 0.48–0.67
// dark), pulled in slightly so a rounded hex cannot land outside it.
const LRANGE = MODE === "night" ? [0.485, 0.665] : [0.44, 0.66];
const CHROMA_FLOOR = 0.1;
const CONTRAST_MIN = 3.0;
/** How far night may move a category's hue off its winter one, in degrees. */
const HUE_SLACK = 8;

/** The shipped winter palette — night's starting point. Keep in sync with `app/app.css`. */
const LIGHT = {
	BABY: "#e6428a",
	BAKERY: "#b87150",
	BEVERAGES: "#0d907c",
	DAIRY: "#a29500",
	DELI: "#7e4300",
	NUTRITION: "#5e8a21",
	FROZEN: "#c274a9",
	MEAT_SEAFOOD: "#ac2848",
	PANTRY: "#916300",
	PRODUCE: "#08633d",
	SNACKS: "#774184",
	OTHER: "#7b15f4",
};

/**
 * The semantic hue window per category, and the lightness window inside it.
 *
 * The hue window is the intent — produce green, meat & seafood crimson, deli
 * roast brown, dairy gold, bakery orange, pantry amber brown, frozen rose (not blue: the primary accent owns 205–285°),
 * beverages teal, nutrition lime, other violet, snacks plum, baby pink. The
 * lightness window is what keeps neighbouring hues apart: the warm run
 * (Deli/Bakery/Dairy/Pantry) and the pink end (Snacks/Baby) alternate dark and
 * light, so two adjacent hue windows can't settle on one colour. `light` uses
 * both; `night` uses neither (it inherits the hue and re-derives lightness
 * across the whole band). Windows must not straddle 0°.
 *
 * Pantry has no window. It was set by hand at hue 78 because the olive the search
 * produced sat too close to Nutrition's lime. Both values are slightly outside
 * sRGB, so they are clipped for scoring and skip the hard constraints.
 */
const CATEGORIES = {
	BABY: { hue: [344, 359], light: [0.58, 0.66] },
	BAKERY: { hue: [46, 62], light: [0.58, 0.66] },
	BEVERAGES: { hue: [168, 190], light: [0.5, 0.62] },
	DAIRY: { hue: [86, 103], light: [0.56, 0.66] },
	DELI: { hue: [58, 80], light: [0.44, 0.54] },
	NUTRITION: { hue: [120, 140], light: [0.52, 0.62] },
	FROZEN: { hue: [332, 348], light: [0.6, 0.66] },
	MEAT_SEAFOOD: { hue: [12, 32], light: [0.44, 0.56] },
	PANTRY: {
		fixed: {
			light: { L: 0.534, C: 0.116, h: 78 },
			night: { L: 0.667, C: 0.146, h: 78 },
		},
	},
	PRODUCE: { hue: [132, 158], light: [0.44, 0.6] },
	SNACKS: { hue: [318, 340], light: [0.44, 0.54] },
	OTHER: { hue: [282, 306], light: [0.46, 0.6] },
};

const NAMES = Object.keys(CATEGORIES);
const N = NAMES.length;

// ---------------------------------------------------------------------------
// Colour maths — sRGB <-> OKLab/OKLCH, WCAG contrast, CVD simulation.
// Ported from the dataviz skill's `validate_palette.js` so the two agree.
// ---------------------------------------------------------------------------

/** Machado, Oliveira & Fernandes (2009), severity 1.0, on linear RGB. */
const MACHADO = {
	protan: [
		[0.152286, 1.052583, -0.204868],
		[0.114503, 0.786281, 0.099216],
		[-0.003882, -0.048116, 1.051998],
	],
	deutan: [
		[0.367322, 0.860646, -0.227968],
		[0.280085, 0.672501, 0.047413],
		[-0.01182, 0.04294, 0.968881],
	],
};

const s2lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lin2s = (c) =>
	c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const hex2srgb = (h) => {
	const s = h.replace(/^#/, "");
	return [0, 2, 4].map((i) => Number.parseInt(s.slice(i, i + 2), 16) / 255);
};
const lin = (h) => hex2srgb(h).map(s2lin);
const relLum = (h) => {
	const [r, g, b] = lin(h);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
	const [hi, lo] = [relLum(a), relLum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

function oklabFromLin([r, g, b]) {
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}
function linFromOklab([L, a, b]) {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
}

/**
 * `null` when the OKLCH triple falls outside sRGB — the caller rejects it —
 * unless `clip` is set, which clamps each channel instead.
 */
function lchToHex(L, C, h, clip = false) {
	const rad = (h * Math.PI) / 180;
	const rgb = linFromOklab([L, C * Math.cos(rad), C * Math.sin(rad)]);
	if (!clip && rgb.some((v) => v < -0.0008 || v > 1.0008)) return null;
	const byte = (v) =>
		Math.round(
			Math.max(0, Math.min(1, lin2s(Math.max(0, Math.min(1, v))))) * 255,
		)
			.toString(16)
			.padStart(2, "0");
	return `#${rgb.map(byte).join("")}`;
}

const oklch = (hex) => {
	const [L, a, b] = oklabFromLin(lin(hex));
	return [
		L,
		Math.hypot(a, b),
		((((Math.atan2(b, a) * 180) / Math.PI) % 360) + 360) % 360,
	];
};

function simulate(hex, kind) {
	const [r, g, b] = lin(hex);
	const M = MACHADO[kind];
	const clamp = (v) => Math.max(0, Math.min(1, v));
	return M.map((row) => clamp(row[0] * r + row[1] * g + row[2] * b));
}

/** Euclidean distance in OKLab ×100. No `kind` -> unsimulated vision. */
function deltaE(h1, h2, kind) {
	const a = oklabFromLin(kind ? simulate(h1, kind) : lin(h1));
	const b = oklabFromLin(kind ? simulate(h2, kind) : lin(h2));
	return 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
const cvdSep = (a, b) =>
	Math.min(deltaE(a, b, "protan"), deltaE(a, b, "deutan"));

// ---------------------------------------------------------------------------
// The search.
// ---------------------------------------------------------------------------

const rnd = (a, b) => a + Math.random() * (b - a);
const hexOf = (p) => lchToHex(p.L, p.C, p.h, p.fixed);
const baseHue = Object.fromEntries(
	NAMES.map((name) => [name, oklch(LIGHT[name])[2]]),
);

/** The lightness window a category may use in this mode. */
const lightnessBand = (name) =>
	MODE === "night" ? LRANGE : CATEGORIES[name].light;

/** The hue window a category may use in this mode. */
const hueBand = (name) =>
	MODE === "night"
		? [baseHue[name] - HUE_SLACK, baseHue[name] + HUE_SLACK]
		: CATEGORIES[name].hue;

/** The hex for a candidate, or `null` if it breaks one of the hard constraints. */
function feasible(candidate, name) {
	const hex = hexOf(candidate);
	if (hex === null) return null;
	const [L, C, h] = oklch(hex);
	const band = lightnessBand(name);
	if (L < band[0] - 0.006 || L > band[1] + 0.006) return null;
	if (C < CHROMA_FLOOR) return null;
	// Compared as a signed angle, so a hue that rounded past 360 still matches.
	const [h0, h1] = hueBand(name);
	const centre = (h0 + h1) / 2;
	const halfWidth = (h1 - h0) / 2;
	const offset = Math.abs(((h - centre + 540) % 360) - 180);
	if (offset > halfWidth + 1) return null;
	if (contrast(hex, SURFACE) < CONTRAST_MIN) return null;
	return hex;
}

const pairScore = (a, b) => Math.min(cvdSep(a, b) / 6, deltaE(a, b) / 12);

function score(palette) {
	const hexes = palette.map(hexOf);
	if (hexes.some((hex) => hex === null)) return -1;
	let worst = Number.POSITIVE_INFINITY;
	for (let i = 0; i < N; i++) {
		for (let j = i + 1; j < N; j++) {
			worst = Math.min(worst, pairScore(hexes[i], hexes[j]));
		}
	}
	return worst;
}

function seed() {
	const palette = [];
	for (const name of NAMES) {
		const { fixed } = CATEGORIES[name];
		if (fixed) {
			palette.push({ ...fixed[MODE], fixed: true });
			continue;
		}
		let found = null;
		for (let attempt = 0; attempt < 20000 && found === null; attempt++) {
			const [h0, h1] = hueBand(name);
			const candidate = {
				L: rnd(...lightnessBand(name)),
				C: rnd(CHROMA_FLOOR, 0.24),
				h: rnd(h0, h1),
			};
			if (feasible(candidate, name) !== null) found = candidate;
		}
		if (found === null) return null;
		palette.push(found);
	}
	return palette;
}

/** Indexes of the categories the search may move. */
const FREE = NAMES.flatMap((name, i) => (CATEGORIES[name].fixed ? [] : [i]));

const RUNS = 12;
const STEPS = 60000;

let best = null;
let bestScore = -1;

for (let run = 0; run < RUNS; run++) {
	const palette = seed();
	if (palette === null) continue;
	let current = score(palette);

	for (let step = 0; step < STEPS; step++) {
		// Linear cooling: wide moves early, fine ones as it settles.
		const temp = 0.05 * (1 - step / STEPS) + 0.002;

		const i = FREE[Math.floor(Math.random() * FREE.length)];
		const name = NAMES[i];
		const previous = { ...palette[i] };
		const candidate = { ...previous };
		const axis = Math.floor(Math.random() * 3);
		if (axis === 0) candidate.L += rnd(-temp, temp);
		else if (axis === 1) candidate.C += rnd(-temp, temp);
		else candidate.h += rnd(-temp * 140, temp * 140);

		const [h0, h1] = hueBand(name);
		const band = lightnessBand(name);
		candidate.h = Math.min(h1, Math.max(h0, candidate.h));
		candidate.C = Math.max(CHROMA_FLOOR, Math.min(0.32, candidate.C));
		candidate.L = Math.min(band[1], Math.max(band[0], candidate.L));
		if (feasible(candidate, name) === null) continue;

		palette[i] = candidate;
		const s = score(palette);
		if (s >= current) current = s;
		else palette[i] = previous;
	}

	if (current > bestScore) {
		bestScore = current;
		best = palette.map((p) => ({ ...p }));
	}
}

if (best === null) {
	console.error(
		"No feasible palette: every seed broke a hard constraint. Widen a hue or lightness window.",
	);
	process.exit(1);
}

// ---------------------------------------------------------------------------
// Report.
// ---------------------------------------------------------------------------

const hexes = best.map(hexOf);
console.log(
	`mode=${MODE}  surface=${SURFACE}  objective=${bestScore.toFixed(3)}  (>= 1.0 clears the all-pairs floor)\n`,
);
NAMES.forEach((name, i) => {
	// A fixed colour prints as set: reading it back from the clipped hex would drift.
	const { fixed } = CATEGORIES[name];
	const [L, C, h] = fixed ? Object.values(fixed[MODE]) : oklch(hexes[i]);
	console.log(
		`${name.padEnd(12)} oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${h.toFixed(1)})  ${hexes[i]}  ${contrast(hexes[i], SURFACE).toFixed(2)}:1${fixed ? "  fixed" : ""}`,
	);
});

let cvd = [Number.POSITIVE_INFINITY, ""];
let normal = [Number.POSITIVE_INFINITY, ""];
for (let i = 0; i < N; i++) {
	for (let j = i + 1; j < N; j++) {
		const label = `${NAMES[i]} / ${NAMES[j]}`;
		const c = cvdSep(hexes[i], hexes[j]);
		if (c < cvd[0]) cvd = [c, label];
		const n = deltaE(hexes[i], hexes[j]);
		if (n < normal[0]) normal = [n, label];
	}
}
console.log(
	`\nall pairs: worst CVD ${cvd[0].toFixed(1)} (${cvd[1]}) · worst normal ${normal[0].toFixed(1)} (${normal[1]})`,
);
console.log(`\nfor validate_palette.js --pairs all:\n${hexes.join(",")}`);
