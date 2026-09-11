/**
 * Derive the `--cat-*` category palette and the donut's ring order.
 *
 * **The ring-order output is unused.** The donut this was written for has been
 * replaced by columns ranked by spend
 * (`app/components/dashboard/category-columns.tsx`), and `DONUT_RING_ORDER` is
 * gone. The colours it found are still the shipped `--cat-*` values;
 * `RING_ORDER` below only pins night to light's search. See
 * `docs/design-tokens.md` § "Category palette" for which pairlist binds now.
 *
 *   node scripts/derive-category-palette.mjs light
 *   node scripts/derive-category-palette.mjs night
 *
 * This is the script behind the numbers in `docs/design-tokens.md` §"Category
 * palette". It is vendored so those numbers are reproducible: adding a twelfth
 * category, or moving one category's hue, means re-running it rather than
 * hand-picking a value and hoping.
 *
 * `light` searches colours *and* the ring order together. `night` keeps both
 * fixed — each category within `HUE_SLACK` of its winter hue, the ring order
 * exactly as shipped — and re-derives only lightness and chroma against night's
 * ground, so the two themes are one palette rather than two. So: run `light`
 * first, paste its output into `app/app.css` and `LIGHT` below and the order
 * into `RING_ORDER`, then run `night`.
 *
 * What it optimises, and why the ring order is part of it: the donut is an
 * *adjacent-pairs* form — a 2px gap means only neighbouring slices touch — so
 * fixing the order fixes which pairs have to separate. The objective is the
 * worst of three pairlists, each normalised against its own thresholds:
 *
 *   - ring neighbours          CVD ΔE ≥ 8,  normal ΔE ≥ 15   (the gate)
 *   - one-away neighbours      CVD ΔE ≥ 6,  normal ΔE ≥ 12   (a category with
 *                              no spend in the period collapses, and its two
 *                              neighbours meet)
 *   - all pairs                CVD ΔE ≥ 6,  normal ΔE ≥ 12   (a legend swatch
 *                              is compared to its slice wherever it sits)
 *
 * Eleven series cannot clear the *ring* thresholds pairwise — the dataviz skill
 * caps all-pairs forms at about three — so the all-pairs term runs at the floor
 * thresholds. Without it the search cheerfully collapses two never-adjacent
 * slices onto the same colour.
 *
 * ΔE is Euclidean distance in OKLab ×100. CVD is simulated with Machado,
 * Oliveira & Fernandes (2009) at severity 1.0, per pair the *worse* of
 * protanopia and deuteranopia. The colour maths and every threshold are taken
 * from the `dataviz` skill's `scripts/validate_palette.js`, which is the tool
 * that has the final say — check a result with it before shipping:
 *
 *   node validate_palette.js "<hexes, in ring order>" --mode light --surface "#ffffff"
 *   node validate_palette.js "<hexes, in ring order>" --mode dark  --surface "#0f172a"
 *
 * Annealing from a random start, so runs differ; it takes a few minutes and the
 * result is a good one, not the optimum. Re-run it if the objective comes back
 * below ~0.85 (the shipped light run scored 0.948, night 0.853).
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
	FRUIT_VEG: "#20683c",
	MEAT: "#c1153f",
	FISH: "#40579d",
	DAIRY: "#957200",
	BAKERY: "#d47800",
	GRAINS: "#7c4d01",
	PANTRY: "#859d55",
	FROZEN: "#409dc3",
	SNACKS: "#943077",
	DRINKS: "#0d8c76",
	OTHER: "#7e4cd8",
};

/** The ring order light's search shipped — night holds it fixed. Nothing in the app reads it since the donut went. */
const RING_ORDER = [
	"DRINKS",
	"BAKERY",
	"FISH",
	"DAIRY",
	"FROZEN",
	"GRAINS",
	"OTHER",
	"FRUIT_VEG",
	"SNACKS",
	"PANTRY",
	"MEAT",
];

/**
 * The semantic hue window per category, and the lightness window inside it.
 *
 * The hue window is the intent — fruit & veg green, meat crimson, fish blue,
 * dairy gold, bakery orange, grains brown, pantry olive, frozen ice-blue,
 * snacks magenta, drinks teal, other violet. The lightness window is what keeps
 * the four warm categories off one mustard: left free, the search notices they
 * are never ring-neighbours and happily makes two of them the same colour.
 * `light` uses both; `night` uses neither (it inherits the hue and re-derives
 * lightness across the whole band).
 */
const CATEGORIES = {
	FRUIT_VEG: { hue: [128, 155], light: [0.44, 0.62] },
	MEAT: { hue: [16, 34], light: [0.44, 0.58] },
	FISH: { hue: [248, 268], light: [0.46, 0.64] },
	DAIRY: { hue: [86, 103], light: [0.56, 0.66] },
	BAKERY: { hue: [48, 68], light: [0.5, 0.66] },
	GRAINS: { hue: [70, 88], light: [0.44, 0.58] },
	PANTRY: { hue: [104, 124], light: [0.48, 0.66] },
	FROZEN: { hue: [205, 232], light: [0.54, 0.66] },
	SNACKS: { hue: [340, 358], light: [0.46, 0.62] },
	DRINKS: { hue: [168, 190], light: [0.5, 0.62] },
	OTHER: { hue: [285, 315], light: [0.46, 0.6] },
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

/** `null` when the OKLCH triple falls outside sRGB — the caller rejects it. */
function lchToHex(L, C, h) {
	const rad = (h * Math.PI) / 180;
	const rgb = linFromOklab([L, C * Math.cos(rad), C * Math.sin(rad)]);
	if (rgb.some((v) => v < -0.0008 || v > 1.0008)) return null;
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
const hexOf = (p) => lchToHex(p.L, p.C, p.h);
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
	// Windows themselves must not straddle 0° — the generator clamps linearly.
	const [h0, h1] = hueBand(name);
	const centre = (h0 + h1) / 2;
	const halfWidth = (h1 - h0) / 2;
	const offset = Math.abs(((h - centre + 540) % 360) - 180);
	if (offset > halfWidth + 1) return null;
	if (contrast(hex, SURFACE) < CONTRAST_MIN) return null;
	return hex;
}

const pairScore = (a, b, cvdTarget, normalFloor) =>
	Math.min(cvdSep(a, b) / cvdTarget, deltaE(a, b) / normalFloor);

function score(palette, order) {
	const hexes = palette.map(hexOf);
	if (hexes.some((hex) => hex === null)) return -1;
	let neighbours = Number.POSITIVE_INFINITY;
	let oneAway = Number.POSITIVE_INFINITY;
	let allPairs = Number.POSITIVE_INFINITY;
	// Cyclic: a donut wraps, so last-to-first is a real neighbour pair.
	for (let i = 0; i < N; i++) {
		const a = hexes[order[i]];
		neighbours = Math.min(
			neighbours,
			pairScore(a, hexes[order[(i + 1) % N]], 8, 15),
		);
		oneAway = Math.min(oneAway, pairScore(a, hexes[order[(i + 2) % N]], 6, 12));
	}
	for (let i = 0; i < N; i++) {
		for (let j = i + 1; j < N; j++) {
			allPairs = Math.min(allPairs, pairScore(hexes[i], hexes[j], 6, 12));
		}
	}
	return Math.min(neighbours, oneAway, allPairs);
}

function seed() {
	const palette = [];
	for (const name of NAMES) {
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

const RUNS = 12;
const STEPS = 60000;
/** Fraction of steps that try a ring swap rather than a colour nudge. */
const SWAP_RATE = MODE === "night" ? 0 : 0.35;

let best = null;
let bestOrder = null;
let bestScore = -1;

for (let run = 0; run < RUNS; run++) {
	const palette = seed();
	if (palette === null) continue;
	let order =
		MODE === "night"
			? RING_ORDER.map((name) => NAMES.indexOf(name))
			: [...Array(N).keys()];
	let current = score(palette, order);

	for (let step = 0; step < STEPS; step++) {
		// Linear cooling: wide moves early, fine ones as it settles.
		const temp = 0.05 * (1 - step / STEPS) + 0.002;

		if (Math.random() < SWAP_RATE) {
			const i = Math.floor(Math.random() * N);
			let j = Math.floor(Math.random() * N);
			while (j === i) j = Math.floor(Math.random() * N);
			const next = [...order];
			[next[i], next[j]] = [next[j], next[i]];
			const s = score(palette, next);
			if (s >= current) {
				current = s;
				order = next;
			}
			continue;
		}

		const i = Math.floor(Math.random() * N);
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
		const s = score(palette, order);
		if (s >= current) current = s;
		else palette[i] = previous;
	}

	if (current > bestScore) {
		bestScore = current;
		best = palette.map((p) => ({ ...p }));
		bestOrder = [...order];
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
	`mode=${MODE}  surface=${SURFACE}  objective=${bestScore.toFixed(3)}  (>= 1.0 clears every threshold)\n`,
);
NAMES.forEach((name, i) => {
	const [L, C, h] = oklch(hexes[i]);
	console.log(
		`${name.padEnd(10)} oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${h.toFixed(1)})  ${hexes[i]}  ${contrast(hexes[i], SURFACE).toFixed(2)}:1`,
	);
});

console.log(`\nring order: ${bestOrder.map((i) => NAMES[i]).join(" -> ")}`);

const worstOf = (pairs) => {
	let cvd = [Number.POSITIVE_INFINITY, ""];
	let normal = [Number.POSITIVE_INFINITY, ""];
	for (const [i, j] of pairs) {
		const label = `${NAMES[i]} / ${NAMES[j]}`;
		const c = cvdSep(hexes[i], hexes[j]);
		if (c < cvd[0]) cvd = [c, label];
		const n = deltaE(hexes[i], hexes[j]);
		if (n < normal[0]) normal = [n, label];
	}
	return `worst CVD ${cvd[0].toFixed(1)} (${cvd[1]}) · worst normal ${normal[0].toFixed(1)} (${normal[1]})`;
};
const cyclic = (distance) =>
	Array.from({ length: N }, (_, i) => [
		bestOrder[i],
		bestOrder[(i + distance) % N],
	]);
const everyPair = [];
for (let i = 0; i < N; i++) {
	for (let j = i + 1; j < N; j++) everyPair.push([i, j]);
}

console.log(`ring neighbours (>= 8 / >= 15): ${worstOf(cyclic(1))}`);
console.log(`one away        (>= 6 / >= 12): ${worstOf(cyclic(2))}`);
console.log(`all pairs       (>= 6 / >= 12): ${worstOf(everyPair)}`);
console.log(
	`\nfor validate_palette.js, in ring order:\n${bestOrder.map((i) => hexes[i]).join(",")}`,
);
