import { type FoodPicture, foodKey } from "~/lib/foods";
import { subcategoryIdFor } from "~/lib/receipt-taxonomy";

/**
 * The kinds of one product that don't compete on price. The product list has
 * one "Tomatoes", and plum tomatoes at one store say nothing about vine
 * tomatoes at another. The printed name tells them apart, in Portuguese,
 * Spanish or English.
 */
export interface Kind {
	id: string;
	name: string;
	picture?: FoodPicture;
}

type Row = readonly [
	printed: RegExp,
	id: string,
	name: string,
	picture?: FoodPicture,
];

/** By product id. The first that fits counts. */
const KINDS: Readonly<Record<string, readonly Row[]>> = {
	bananas: [[/\bMADEIRA\b/, "madeira", "Madeira bananas"]],
	apples: [
		[/\bREINETA|\bRUSSET/, "russet", "Russet apples"],
		[/\bPINK LADY\b/, "pink-lady", "Pink Lady apples"],
		[/\bGRANNY/, "granny-smith", "Granny Smith apples"],
		[/\bGOLDEN\b/, "golden", "Golden apples"],
		[/\bFUJI\b/, "fuji", "Fuji apples"],
		[/\bGALA\b/, "gala", "Gala apples"],
		[/\bVERM|\bROJA|\bRED\b|\bSTARKING/, "red", "Red apples"],
		[/\bVERDE|\bGREEN\b/, "green", "Green apples"],
	],
	pears: [
		[/\bROCHA\b/, "rocha", "Rocha pears"],
		[/\bCONFER/, "conference", "Conference pears"],
		[/\bERCOLINI/, "ercolini", "Ercolini pears"],
	],
	peaches: [[/\bPARAGUA|\bFLAT\b/, "flat", "Flat peaches"]],
	nectarines: [[/\bPLATERINA|\bFLAT\b/, "flat", "Flat nectarines"]],
	kiwis: [[/\bGOLD|\bSUNGOLD|\bAMAR/, "gold", "Golden kiwis"]],
	mangoes: [
		[/\bPALMER\b/, "palmer", "Palmer mangoes"],
		[/\bAVIAO\b|\bAVION\b/, "air", "Air-freighted mangoes"],
	],
	tomatoes: [
		[/\bKUMATO\b/, "kumato", "Kumato tomatoes"],
		[
			/\bCHUCHA|\bALONGADO|\bPERA\b|\bPLUM\b/,
			"plum",
			"Plum tomatoes",
			"plumtomato",
		],
		[/\bCACHO|\bRAMA\b|\bVINE\b/, "vine", "Vine tomatoes"],
		[/\bCORACAO|\bCORAZON|\bBEEF\b/, "beef", "Beef tomatoes"],
		[/\bROSA\b|\bPINK\b/, "pink", "Pink tomatoes"],
	],
	"cherry-tomatoes": [
		[/\bNEGRO|\bPRETO|\bBLACK\b/, "black", "Black cherry tomatoes"],
		[
			/\bALONGADO|\bCHUCHA|\bPERA\b|\bPLUM\b/,
			"plum",
			"Baby plum tomatoes",
			"plumtomato",
		],
	],
	onions: [
		[/\bROX|\bMORADA|\bRED\b/, "red", "Red onions"],
		[/\bDOCE|\bDULCE|\bSWEET\b/, "sweet", "Sweet onions"],
	],
	potatoes: [
		[/\bVERM|\bROJA|\bRED\b/, "red", "Red potatoes"],
		[/\bNOVA|\bNUEVA|\bNEW\b|\bBABY\b/, "new", "New potatoes"],
	],
	peppers: [
		[/\bTRICOLOR|\bMIX|\bTRIO\b/, "mixed", "Mixed peppers"],
		[/\bVERM|\bROJO|\bRED\b/, "red", "Red peppers"],
		[/\bVERDE|\bGREEN\b/, "green", "Green peppers"],
		[/\bAMAR|\bYELLOW\b/, "yellow", "Yellow peppers"],
	],
	walnuts: [
		[/\bMIOLO|\bPELADA|\bSHELLED\b|\bHALVES\b/, "shelled", "Shelled walnuts"],
		[/\bCASCA\b|\bCASCARA\b|\bIN SHELL\b/, "in-shell", "Walnuts in shell"],
	],
	eggs: [
		[/\bBIO|\bORGANIC|\bECOLOG/, "organic", "Organic eggs"],
		[
			/\bLIVRE|\bSOLO\b|\bCAMP|\bSUELO\b|\bFREE\b/,
			"free-range",
			"Free-range eggs",
		],
	],
	"chicken-legs-and-thighs": [
		[/\bDESOSS|\bDESHUES|\bBONELESS\b/, "boneless", "Boneless chicken thighs"],
		[/\bPERNA|\bLEGS?\b/, "legs", "Chicken legs"],
		[/\bCOXA|\bMUSLO|\bTHIGH/, "thighs", "Chicken thighs"],
	],
	turkey: [
		[/\bPERNA|\bMUSLO|\bLEGS?\b/, "legs", "Turkey legs"],
		[/\bASA|\bALA|\bWING/, "wings", "Turkey wings"],
		[/\bCOSTEL|\bCHOP/, "chops", "Turkey chops"],
	],
	"herbal-tea": [
		[/\bTILIA\b|\bTILA\b|\bLINDEN\b/, "linden", "Linden tea"],
		[
			/\bCAMOMILA\b|\bMANZANILLA\b|\bCH?AMOMILE\b/,
			"chamomile",
			"Chamomile tea",
		],
		[/\bROOIBOS\b/, "rooibos", "Rooibos"],
	],
};

/** Every fish is sold whole, in steaks and in fillets, at very different prices. */
const CUTS: readonly Row[] = [
	[/\bFILE|\bFILLET|\bLOMB|\bLOMO/, "fillets", "fillets"],
	[/\bPOSTA|\bRODAJA|\bSTEAK/, "steaks", "steaks"],
];
const FISH = subcategoryIdFor("MEAT_SEAFOOD", "Fresh Fish & Seafood");

/** Capitals without accents, as the patterns above are written. */
export const capitals = (text: string): string =>
	text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toUpperCase();

/** The kind a printed name gives away, or null for the product as it is. */
export function kindOf(
	productName: string,
	printed: string,
	subcategoryId: string,
): Kind | null {
	const text = capitals(printed);
	const fits = ([pattern]: Row) => pattern.test(text);
	const kind = KINDS[foodKey(productName)]?.find(fits);
	if (kind) return { id: kind[1], name: kind[2], picture: kind[3] };
	const cut = subcategoryId === FISH ? CUTS.find(fits) : undefined;
	// "Tuna steaks" says it already.
	return cut && !productName.endsWith(cut[2])
		? { id: cut[1], name: `${productName} ${cut[2]}` }
		: null;
}
