import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import { type ListedProductId, listedProduct } from "~/lib/product-list";
import { isNotFood } from "~/lib/receipt-taxonomy";
import { reconcileReceipt } from "~/lib/reconciliation";
import { checkTransactionDatePlausibility } from "~/lib/review-date-plausibility";
import { pickOf } from "~/lib/scan-pick";

/**
 * The demo's sample receipts, as code: made-up stores, products and prices,
 * and the dates they were bought on, counted back from an anchor day.
 *
 * Everything here is a pure function of that anchor. `demo-data.server.ts`
 * writes the result to the database and `demo-picture.server.ts` draws it, so
 * a receipt and its picture can't disagree.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

type SampleItem = ExtractedReceipt["receipt"]["items"][number];

/* ---------- Stores ---------- */

/**
 * Invented names, checked by a test against the real chains the app knows: an
 * invented price must never appear under a real store's name.
 */
const STORES = {
	larkmoor: { name: "LARKMOOR MARKET", address: "12 Sample Street" },
	pennywren: { name: "PENNYWREN", address: "85 Example Road" },
	fennelbrook: { name: "FENNELBROOK FARM SHOP", address: "3 Sample Lane" },
	quillmere: { name: "QUILLMERE BAKERY", address: "27 Example Square" },
	lantern: { name: "LANTERN ASIAN MARKET", address: "14 Sample Wharf" },
	saffron: { name: "SAFFRON CORNER", address: "7 Example Arcade" },
} as const;

type StoreKey = keyof typeof STORES;

/* ---------- Products ---------- */

/** What a store charges: `[from this many days ago, cents]`, oldest first. */
type PriceSteps = readonly (readonly [daysAgo: number, cents: number])[];

type Product = {
	/** As printed. The same at every store, so its prices can be compared. */
	name: string;
	/** What it is on the product list. */
	product: ListedProductId;
	unit?: "kg";
	tax?: "B" | "C";
	prices: Partial<Record<StoreKey, PriceSteps>>;
};

const TAX_RATE_PERCENT = { A: 6, B: 13, C: 23 } as const;

/** Before the first receipt, so a price from here on covers all of them. */
const START = 460;

const PRODUCTS = {
	milk: {
		name: "WHOLE MILK 1L",
		product: "whole-milk",
		prices: {
			larkmoor: [
				[START, 95],
				[150, 99],
				[60, 105],
			],
			pennywren: [
				[START, 86],
				[110, 89],
				[40, 92],
			],
		},
	},
	oatDrink: {
		name: "OAT DRINK 1L",
		product: "oat-drink",
		prices: {
			larkmoor: [
				[START, 189],
				[90, 179],
			],
		},
	},
	butter: {
		name: "UNSALTED BUTTER 250G",
		product: "butter",
		prices: {
			larkmoor: [
				[START, 249],
				[170, 269],
				[80, 289],
			],
			pennywren: [
				[START, 229],
				[100, 249],
			],
		},
	},
	eggs: {
		name: "FREE RANGE EGGS 12PCS",
		product: "eggs",
		prices: {
			larkmoor: [
				[START, 319],
				[130, 339],
				[45, 359],
			],
			fennelbrook: [
				[START, 380],
				[70, 395],
			],
		},
	},
	yogurt: {
		name: "NATURAL YOGURT 500G",
		product: "natural-yogurt",
		prices: { pennywren: [[START, 139]] },
	},
	/** Sold by the piece with no weight printed, so each one costs its own price. */
	cheddar: {
		name: "MATURE CHEDDAR WEDGE",
		product: "cheddar",
		prices: { larkmoor: [[START, 412]] },
	},
	sourdough: {
		name: "SOURDOUGH LOAF",
		product: "sourdough-bread",
		prices: {
			quillmere: [
				[START, 380],
				[140, 400],
				[50, 420],
			],
		},
	},
	rolls: {
		name: "WHITE ROLLS X6",
		product: "bread-rolls",
		prices: {
			larkmoor: [
				[START, 129],
				[100, 135],
			],
		},
	},
	croissant: {
		name: "BUTTER CROISSANT",
		product: "croissants",
		tax: "C",
		prices: {
			quillmere: [
				[START, 140],
				[75, 150],
			],
		},
	},
	cinnamonBun: {
		name: "CINNAMON BUN",
		product: "pastries",
		tax: "C",
		prices: { quillmere: [[START, 220]] },
	},
	bananas: {
		name: "BANANAS",
		product: "bananas",
		unit: "kg",
		prices: {
			larkmoor: [
				[START, 125],
				[160, 119],
				[60, 129],
			],
			pennywren: [
				[START, 109],
				[90, 115],
			],
		},
	},
	apples: {
		name: "GALA APPLES",
		product: "apples",
		unit: "kg",
		prices: {
			larkmoor: [
				[START, 219],
				[120, 199],
				[50, 229],
			],
			fennelbrook: [
				[START, 240],
				[100, 250],
			],
		},
	},
	strawberries: {
		name: "STRAWBERRIES 400G",
		product: "strawberries",
		prices: {
			larkmoor: [[START, 379]],
			fennelbrook: [
				[START, 390],
				[180, 320],
			],
		},
	},
	tomatoes: {
		name: "VINE TOMATOES",
		product: "tomatoes",
		unit: "kg",
		prices: {
			larkmoor: [
				[START, 279],
				[190, 229],
				[110, 249],
				[55, 299],
			],
			fennelbrook: [
				[START, 320],
				[150, 295],
			],
		},
	},
	potatoes: {
		name: "WHITE POTATOES",
		product: "potatoes",
		unit: "kg",
		prices: {
			pennywren: [
				[START, 99],
				[80, 109],
			],
			fennelbrook: [[START, 125]],
		},
	},
	onions: {
		name: "BROWN ONIONS",
		product: "onions",
		unit: "kg",
		prices: { pennywren: [[START, 95]] },
	},
	carrots: {
		name: "BUNCHED CARROTS",
		product: "carrots",
		unit: "kg",
		prices: {
			larkmoor: [[START, 195]],
			fennelbrook: [
				[START, 145],
				[120, 155],
			],
		},
	},
	salad: {
		name: "MIXED LEAVES 120G",
		product: "mixed-salad-leaves",
		prices: {
			larkmoor: [
				[START, 149],
				[95, 159],
			],
		},
	},
	chicken: {
		name: "CHICKEN BREAST",
		product: "chicken-breast",
		unit: "kg",
		prices: {
			larkmoor: [
				[START, 749],
				[140, 779],
				[50, 829],
			],
		},
	},
	mince: {
		name: "BEEF MINCE 500G",
		product: "beef-mince",
		prices: {
			larkmoor: [
				[START, 499],
				[120, 529],
				[40, 579],
			],
			pennywren: [
				[START, 459],
				[95, 485],
			],
		},
	},
	salmon: {
		name: "SALMON FILLETS 250G",
		product: "salmon",
		prices: {
			larkmoor: [
				[START, 549],
				[85, 579],
			],
		},
	},
	tuna: {
		name: "TUNA IN OLIVE OIL 120G",
		product: "canned-tuna",
		tax: "B",
		prices: {
			pennywren: [
				[START, 119],
				[120, 125],
			],
		},
	},
	spaghetti: {
		name: "SPAGHETTI 500G",
		product: "spaghetti",
		prices: { pennywren: [[START, 89]], larkmoor: [[START, 105]] },
	},
	rice: {
		name: "BASMATI RICE 1KG",
		product: "basmati-rice",
		prices: {
			pennywren: [
				[START, 229],
				[130, 219],
			],
		},
	},
	oliveOil: {
		name: "EXTRA VIRGIN OLIVE OIL 750ML",
		product: "olive-oil",
		prices: {
			larkmoor: [
				[START, 899],
				[180, 849],
				[100, 779],
				[35, 729],
			],
			pennywren: [
				[START, 799],
				[90, 699],
			],
		},
	},
	choppedTomatoes: {
		name: "CHOPPED TOMATOES 400G",
		product: "canned-tomatoes",
		tax: "B",
		prices: { pennywren: [[START, 69]] },
	},
	oats: {
		name: "ROLLED OATS 1KG",
		product: "oats",
		prices: {
			pennywren: [
				[START, 149],
				[105, 159],
			],
		},
	},
	honey: {
		name: "WILDFLOWER HONEY 340G",
		product: "honey",
		prices: { fennelbrook: [[START, 690]], larkmoor: [[START, 795]] },
	},
	coffee: {
		name: "GROUND COFFEE 250G",
		product: "ground-coffee",
		tax: "C",
		prices: {
			larkmoor: [
				[START, 399],
				[170, 449],
				[70, 489],
			],
			pennywren: [
				[START, 349],
				[85, 389],
			],
		},
	},
	orangeJuice: {
		name: "ORANGE JUICE 1L",
		product: "orange-juice",
		tax: "C",
		prices: {
			larkmoor: [
				[START, 229],
				[125, 249],
				[40, 275],
			],
		},
	},
	water: {
		name: "SPARKLING WATER 1.5L",
		product: "sparkling-water",
		tax: "B",
		prices: { pennywren: [[START, 45]] },
	},
	wine: {
		name: "RED WINE 75CL",
		product: "red-wine",
		tax: "B",
		prices: { larkmoor: [[START, 549]] },
	},
	chocolate: {
		name: "DARK CHOCOLATE 100G",
		product: "dark-chocolate",
		tax: "C",
		prices: {
			larkmoor: [
				[START, 179],
				[150, 199],
				[60, 239],
			],
			pennywren: [
				[START, 129],
				[70, 149],
			],
		},
	},
	crisps: {
		name: "SEA SALT CRISPS 150G",
		product: "crisps",
		tax: "C",
		prices: {
			pennywren: [
				[START, 119],
				[115, 129],
			],
		},
	},
	peas: {
		name: "FROZEN PEAS 1KG",
		product: "frozen-peas",
		prices: {
			pennywren: [
				[START, 179],
				[125, 189],
			],
		},
	},
	iceCream: {
		name: "VANILLA ICE CREAM 900ML",
		product: "ice-cream",
		tax: "C",
		prices: { larkmoor: [[START, 449]] },
	},
	dishSoap: {
		name: "DISH SOAP 500ML",
		product: "cleaning-products",
		tax: "C",
		prices: { pennywren: [[START, 165]] },
	},
	thighs: {
		name: "CHICKEN THIGHS 600G",
		product: "chicken-legs-and-thighs",
		prices: {
			larkmoor: [
				[START, 449],
				[210, 479],
				[75, 519],
			],
		},
	},
	hake: {
		name: "HAKE FILLETS 400G",
		product: "hake",
		prices: {
			larkmoor: [
				[START, 649],
				[160, 679],
			],
		},
	},
	sardines: {
		name: "SARDINES IN TOMATO 125G",
		product: "canned-sardines",
		tax: "B",
		prices: { pennywren: [[START, 115]] },
	},
	pork: {
		name: "PORK CHOPS 500G",
		product: "pork-chops",
		prices: {
			pennywren: [
				[START, 429],
				[140, 455],
			],
		},
	},
	peanuts: {
		name: "SALTED PEANUTS 200G",
		product: "peanuts",
		tax: "C",
		prices: { pennywren: [[START, 129]] },
	},
	peanutButter: {
		name: "CRUNCHY PEANUT BUTTER 340G",
		product: "peanut-butter",
		prices: { larkmoor: [[START, 349]] },
	},
	almonds: {
		name: "WHOLE ALMONDS 200G",
		product: "almonds",
		tax: "C",
		prices: {
			pennywren: [
				[START, 329],
				[150, 349],
			],
		},
	},
	walnuts: {
		name: "WALNUT HALVES 150G",
		product: "walnuts",
		tax: "C",
		prices: { larkmoor: [[START, 319]] },
	},
	cashews: {
		name: "ROASTED CASHEWS 150G",
		product: "cashews",
		tax: "C",
		prices: {
			larkmoor: [
				[START, 299],
				[120, 329],
			],
		},
	},
	cola: {
		name: "COLA 1.5L",
		product: "cola",
		tax: "C",
		prices: { pennywren: [[START, 149]] },
	},
	kefir: {
		name: "PLAIN KEFIR 500ML",
		product: "kefir",
		prices: {
			larkmoor: [
				[START, 159],
				[130, 169],
			],
		},
	},
	herbalTea: {
		name: "CAMOMILE TEA 20 BAGS",
		product: "herbal-tea",
		tax: "C",
		prices: { pennywren: [[START, 139]] },
	},
	cookies: {
		name: "OAT COOKIES 200G",
		product: "cookies",
		tax: "C",
		prices: { larkmoor: [[START, 189]] },
	},
	peppers: {
		name: "RED PEPPERS",
		product: "peppers",
		unit: "kg",
		prices: {
			pennywren: [[START, 399]],
			larkmoor: [
				[START, 299],
				[100, 329],
			],
		},
	},
	courgettes: {
		name: "COURGETTES",
		product: "courgettes",
		unit: "kg",
		prices: { larkmoor: [[START, 189]] },
	},
	mushrooms: {
		name: "WHITE MUSHROOMS 250G",
		product: "mushrooms",
		prices: { pennywren: [[START, 135]] },
	},
	spinach: {
		name: "BABY SPINACH 200G",
		product: "spinach",
		prices: { larkmoor: [[START, 169]] },
	},
	broccoli: {
		name: "BROCCOLI",
		product: "broccoli",
		unit: "kg",
		prices: {
			pennywren: [[START, 285]],
			larkmoor: [
				[START, 219],
				[90, 239],
			],
		},
	},
	oranges: {
		name: "ORANGES",
		product: "oranges",
		unit: "kg",
		prices: {
			pennywren: [
				[START, 129],
				[110, 139],
			],
		},
	},
	grapes: {
		name: "RED GRAPES 500G",
		product: "grapes",
		prices: { larkmoor: [[START, 249]] },
	},
	lemons: {
		name: "LEMONS",
		product: "lemons",
		unit: "kg",
		prices: { pennywren: [[START, 179]] },
	},
	avocados: {
		name: "RIPE AVOCADOS X2",
		product: "avocados",
		prices: {
			pennywren: [[START, 249]],
			larkmoor: [
				[START, 199],
				[80, 219],
			],
		},
	},
	hummus: {
		name: "CLASSIC HUMMUS 200G",
		product: "hummus",
		prices: { pennywren: [[START, 145]] },
	},
	pizza: {
		name: "MARGHERITA PIZZA 330G",
		product: "frozen-pizza",
		tax: "C",
		prices: { pennywren: [[START, 259]] },
	},
	mozzarella: {
		name: "MOZZARELLA 125G",
		product: "mozzarella",
		prices: { pennywren: [[START, 99]] },
	},
	kitchenRoll: {
		name: "KITCHEN ROLL X4",
		product: "paper-products",
		tax: "C",
		prices: { pennywren: [[START, 279]] },
	},
	mangoes: {
		name: "MANGO",
		product: "mangoes",
		prices: { larkmoor: [[START, 179]] },
	},
	figs: {
		name: "FRESH FIGS 250G",
		product: "figs",
		prices: { larkmoor: [[START, 299]] },
	},
	gnocchi: {
		name: "POTATO GNOCCHI 500G",
		product: "gnocchi",
		prices: { larkmoor: [[START, 199]] },
	},
	halloumi: {
		name: "HALLOUMI 225G",
		product: "halloumi",
		prices: { larkmoor: [[START, 329]] },
	},
	pomegranates: {
		name: "POMEGRANATE",
		product: "pomegranates",
		prices: { larkmoor: [[START, 149]] },
	},
	persimmons: {
		name: "PERSIMMONS 500G",
		product: "persimmons",
		prices: { larkmoor: [[START, 249]] },
	},
	/* What one comes across now and then: for finding a price on Prices. */
	coconutMilkSmall: {
		name: "COCONUT MILK 250ML",
		product: "coconut-milk",
		tax: "C",
		prices: { larkmoor: [[START, 159]], saffron: [[START, 145]] },
	},
	coconutMilk: {
		name: "COCONUT MILK 400ML",
		product: "coconut-milk",
		tax: "C",
		prices: { lantern: [[START, 199]], saffron: [[START, 179]] },
	},
	coconutMilkLarge: {
		name: "COCONUT MILK 1L",
		product: "coconut-milk",
		tax: "C",
		prices: {
			lantern: [
				[START, 359],
				[60, 379],
			],
			pennywren: [[START, 449]],
		},
	},
	coconutOil: {
		name: "COCONUT OIL 300ML",
		product: "coconut-oil",
		prices: { saffron: [[START, 549]] },
	},
	coconuts: {
		name: "COCONUT",
		product: "coconuts",
		prices: { lantern: [[START, 189]] },
	},
	eggWhites: {
		name: "EGG WHITES 500G",
		product: "egg-whites",
		prices: { fennelbrook: [[START, 295]] },
	},
	eggWhitesSmall: {
		name: "EGG WHITES 330G",
		product: "egg-whites",
		prices: { larkmoor: [[START, 279]] },
	},
	dates: {
		name: "MEDJOOL DATES",
		product: "dates",
		unit: "kg",
		prices: { saffron: [[START, 1290]] },
	},
	riceNoodles: {
		name: "RICE NOODLES 400G",
		product: "rice-noodles",
		prices: { lantern: [[START, 195]] },
	},
	soySauce: {
		name: "SOY SAUCE 500ML",
		product: "soy-sauce",
		tax: "C",
		prices: { lantern: [[START, 319]] },
	},
	curryPaste: {
		name: "RED CURRY PASTE 114G",
		product: "curry-paste-and-sauce",
		tax: "C",
		prices: { lantern: [[START, 229]] },
	},
	tofu: {
		name: "FIRM TOFU 400G",
		product: "tofu",
		prices: { lantern: [[START, 249]] },
	},
	matcha: {
		name: "MATCHA 80G",
		product: "matcha",
		tax: "C",
		prices: { saffron: [[START, 899]] },
	},
	tahini: {
		name: "TAHINI 300G",
		product: "tahini",
		prices: { saffron: [[START, 429]] },
	},
} as const satisfies Record<string, Product>;

type ProductKey = keyof typeof PRODUCTS;

/* ---------- Receipts ---------- */

type LineOptions = {
	/** This line's own price, for a product with no one shelf price. */
	price?: number;
	/** Cents taken off by an offer anyone gets. */
	offer?: number;
	/** Cents taken off by a loyalty card. */
	card?: number;
};

/** A product, how many (or how many kg; one when left out), and its extras. */
type Line = readonly [
	product: ProductKey,
	quantity?: number,
	options?: LineOptions,
];

type SampleReceipt = {
	/** Also the row's id. Never reuse one for a different receipt. */
	id: string;
	store: StoreKey;
	/** Days before the anchor, a Monday: 2 is a Saturday, 5 a Wednesday. */
	daysAgo: number;
	time: string;
	lines: readonly Line[];
};

function receipt(
	number: number,
	daysAgo: number,
	time: string,
	store: StoreKey,
	lines: readonly Line[],
): SampleReceipt {
	const id = `demo-${String(number).padStart(2, "0")}`;
	return { id, store, daysAgo, time, lines };
}

const SINGLE_RECEIPTS: readonly SampleReceipt[] = [
	receipt(1, 240, "10:42", "larkmoor", [
		["milk", 2],
		["butter"],
		["eggs"],
		["bananas", 1.184],
		["tomatoes", 0.642],
		["chicken", 0.728],
		["coffee"],
		["oliveOil"],
	]),
	receipt(2, 236, "18:15", "pennywren", [
		["spaghetti", 2],
		["choppedTomatoes", 4],
		["onions", 1.02],
		["yogurt", 2],
		["water", 6],
		["dishSoap"],
	]),
	receipt(3, 232, "09:20", "quillmere", [["sourdough"], ["croissant", 2]]),
	receipt(4, 226, "11:05", "larkmoor", [
		["milk", 2],
		["mince"],
		["cheddar", 1, { price: 412 }],
		["apples", 0.946],
		["salad"],
		["orangeJuice"],
		["chocolate", 2],
		["wine"],
	]),
	receipt(5, 219, "10:30", "fennelbrook", [
		["eggs"],
		["strawberries"],
		["carrots", 0.785],
		["potatoes", 2.14],
	]),
	receipt(6, 215, "18:40", "pennywren", [
		["milk", 3],
		["oats"],
		["rice"],
		["tuna", 3],
		["bananas", 1.056],
		["crisps", 2],
		["coffee"],
	]),
	receipt(7, 212, "10:55", "larkmoor", [
		["milk", 2],
		["eggs"],
		["rolls"],
		["tomatoes", 0.588],
		["salmon"],
		["oatDrink"],
		["iceCream", 1, { offer: 100 }],
	]),
	receipt(8, 205, "09:35", "quillmere", [["sourdough"], ["cinnamonBun", 2]]),
	receipt(9, 201, "18:25", "pennywren", [
		["spaghetti", 2],
		["choppedTomatoes", 3],
		["potatoes", 1.85],
		["mince"],
		["peas"],
		["yogurt", 2],
		["chocolate"],
	]),
	receipt(10, 198, "11:12", "larkmoor", [
		["milk", 2],
		["butter", 1, { card: 30 }],
		["bananas", 0.974],
		["chicken", 0.812],
		["cheddar", 1, { price: 448 }],
		["orangeJuice"],
		["coffee"],
		["salad"],
	]),
	receipt(11, 191, "10:20", "fennelbrook", [
		["tomatoes", 0.912],
		["apples", 1.21],
		["eggs"],
		["honey"],
	]),
	receipt(12, 187, "18:50", "pennywren", [
		["milk", 3],
		["oliveOil"],
		["rice"],
		["onions", 0.88],
		["water", 6],
		["crisps"],
		["dishSoap"],
	]),
	receipt(13, 184, "10:48", "larkmoor", [
		["milk", 2],
		["eggs"],
		["mince"],
		["tomatoes", 0.714],
		["apples", 0.862],
		["rolls"],
		["chocolate"],
		["wine"],
	]),
	receipt(14, 177, "09:15", "quillmere", [["sourdough"], ["croissant", 3]]),
	receipt(15, 173, "18:05", "pennywren", [
		["spaghetti", 3],
		["choppedTomatoes", 4],
		["tuna", 3],
		["oats"],
		["bananas", 1.132],
		["yogurt", 2],
		["butter"],
	]),
	receipt(16, 170, "11:20", "larkmoor", [
		["milk", 2],
		["butter"],
		["oliveOil"],
		["coffee"],
		["chicken", 0.694],
		["salad"],
		["orangeJuice"],
	]),
	receipt(17, 163, "10:10", "fennelbrook", [
		["strawberries", 2],
		["carrots", 0.92],
		["potatoes", 1.76],
		["eggs"],
	]),
	receipt(18, 159, "18:35", "pennywren", [
		["milk", 3],
		["mince"],
		["peas"],
		["potatoes", 2.06],
		["coffee"],
		["water", 6],
	]),
	receipt(19, 156, "10:50", "larkmoor", [
		["milk", 2],
		["eggs"],
		["bananas", 1.246],
		["tomatoes", 0.83],
		["salmon"],
		["cheddar", 1, { price: 396 }],
		["oatDrink", 2],
		["iceCream", 1, { offer: 100 }],
	]),
	receipt(20, 145, "18:20", "pennywren", [
		["spaghetti", 2],
		["choppedTomatoes", 4],
		["rice"],
		["onions", 1.14],
		["yogurt", 2],
		["chocolate", 2],
		["crisps", 2],
	]),
	receipt(21, 142, "11:02", "larkmoor", [
		["milk", 2],
		["mince"],
		["chocolate"],
		["apples", 1.034],
		["salad"],
		["orangeJuice"],
		["rolls"],
		["coffee", 1, { card: 50 }],
	]),
	receipt(22, 135, "09:28", "quillmere", [
		["sourdough"],
		["croissant", 2],
		["cinnamonBun"],
	]),
	receipt(23, 131, "18:45", "pennywren", [
		["milk", 3],
		["tuna", 3],
		["bananas", 0.968],
		["oliveOil"],
		["butter"],
		["dishSoap"],
	]),
	receipt(24, 128, "10:36", "larkmoor", [
		["milk", 2],
		["eggs"],
		["chicken", 0.756],
		["tomatoes", 0.692],
		["bananas", 1.088],
		["oatDrink"],
		["wine"],
	]),
	receipt(25, 121, "10:25", "fennelbrook", [
		["eggs"],
		["tomatoes", 1.05],
		["strawberries"],
		["potatoes", 1.92],
	]),
	receipt(26, 117, "18:12", "pennywren", [
		["spaghetti", 2],
		["choppedTomatoes", 3],
		["oats"],
		["peas"],
		["mince"],
		["yogurt", 2],
		["water", 6],
	]),
	receipt(27, 114, "11:08", "larkmoor", [
		["milk", 2],
		["butter"],
		["apples", 0.918],
		["cheddar", 1, { price: 431 }],
		["orangeJuice"],
		["salmon"],
		["chocolate", 2],
	]),
	receipt(28, 107, "09:22", "quillmere", [["sourdough"], ["cinnamonBun", 2]]),
	receipt(29, 103, "18:30", "pennywren", [
		["milk", 3],
		["rice"],
		["coffee"],
		["onions", 0.94],
		["tuna", 3],
		["crisps", 2],
	]),
	receipt(30, 100, "10:44", "larkmoor", [
		["milk", 2],
		["eggs"],
		["oliveOil"],
		["mince"],
		["tomatoes", 0.756],
		["rolls"],
		["salad"],
		["bananas", 1.152],
	]),
	receipt(31, 93, "10:15", "fennelbrook", [
		["apples", 1.36],
		["carrots", 0.84],
		["eggs"],
		["tomatoes", 0.77],
	]),
	receipt(32, 86, "11:16", "larkmoor", [
		["milk", 2],
		["chicken", 0.802],
		["coffee"],
		["orangeJuice"],
		["oatDrink"],
		["chocolate"],
		["butter", 1, { card: 30 }],
	]),
	receipt(33, 82, "18:22", "pennywren", [
		["spaghetti", 2],
		["choppedTomatoes", 4],
		["milk", 3],
		["mince"],
		["oliveOil"],
		["bananas", 1.02],
		["butter"],
	]),
	receipt(34, 72, "10:40", "larkmoor", [
		["milk", 2],
		["eggs"],
		["salmon"],
		["apples", 0.88],
		["cheddar", 1, { price: 467 }],
		["salad"],
		["wine"],
		["butter"],
	]),
	receipt(35, 68, "18:55", "pennywren", [
		["potatoes", 2.22],
		["oats"],
		["peas"],
		["yogurt", 2],
		["chocolate", 2],
		["coffee"],
		["dishSoap"],
	]),
	receipt(36, 65, "09:18", "quillmere", [["sourdough"], ["croissant", 3]]),
	receipt(37, 58, "11:10", "larkmoor", [
		["milk", 2],
		["mince"],
		["tomatoes", 0.684],
		["bananas", 1.21],
		["coffee"],
		["orangeJuice"],
		["rolls"],
		["chocolate"],
	]),
	receipt(38, 51, "10:28", "fennelbrook", [
		["eggs"],
		["apples", 1.18],
		["carrots", 0.96],
		["potatoes", 2.05],
		["honey"],
	]),
	receipt(39, 47, "18:18", "pennywren", [
		["milk", 3],
		["spaghetti", 3],
		["choppedTomatoes", 4],
		["rice"],
		["tuna", 3],
		["onions", 1.08],
		["water", 6],
	]),
	receipt(40, 44, "10:52", "larkmoor", [
		["milk", 2],
		["butter"],
		["eggs"],
		["chicken", 0.774],
		["tomatoes", 0.61],
		["oatDrink"],
		["salad"],
	]),
	receipt(41, 37, "09:30", "quillmere", [
		["sourdough"],
		["croissant", 2],
		["cinnamonBun"],
	]),
	receipt(42, 30, "11:04", "larkmoor", [
		["milk", 2],
		["oliveOil"],
		["mince"],
		["apples", 0.99],
		["orangeJuice"],
		["cheddar", 1, { price: 439 }],
		["chocolate", 2],
		["iceCream", 1, { offer: 100 }],
	]),
	receipt(43, 19, "18:28", "pennywren", [
		["milk", 3],
		["mince"],
		["oliveOil"],
		["bananas", 1.104],
		["butter"],
		["oats"],
		["crisps", 2],
		["coffee"],
	]),
	receipt(44, 16, "10:46", "larkmoor", [
		["milk", 2],
		["eggs"],
		["coffee"],
		["chicken", 0.836],
		["tomatoes", 0.722],
		["bananas", 1.096],
		["salmon"],
		["wine"],
	]),
	receipt(45, 9, "09:24", "quillmere", [["sourdough"], ["croissant", 2]]),

	// Stores gone to now and then, and what else there was of the same.
	receipt(46, 107, "15:20", "lantern", [
		["coconutMilkLarge"],
		["riceNoodles", 2],
		["curryPaste"],
		["tofu"],
	]),
	receipt(47, 88, "17:45", "saffron", [
		["coconutMilk", 2],
		["coconutOil"],
		["dates", 0.412],
		["tahini"],
	]),
	receipt(48, 74, "11:48", "larkmoor", [
		["eggWhitesSmall"],
		["carrots", 0.64],
		["honey"],
		["strawberries"],
	]),
	receipt(49, 66, "15:05", "lantern", [
		["coconutMilk", 2, { offer: 60 }],
		["soySauce"],
		["coconuts"],
		["tofu"],
	]),
	receipt(50, 53, "18:52", "pennywren", [
		["coconutMilkLarge"],
		["peppers", 0.48],
		["broccoli", 0.52],
		["avocados"],
	]),
	receipt(51, 39, "10:12", "fennelbrook", [
		["eggWhites", 3],
		["eggs"],
		["tomatoes", 0.74],
	]),
	receipt(52, 32, "17:30", "larkmoor", [["coconutMilkSmall"], ["spinach"]]),
	receipt(53, 23, "15:40", "lantern", [
		["coconutMilkLarge", 2],
		["riceNoodles"],
		["soySauce"],
	]),
	receipt(54, 12, "17:55", "saffron", [
		["coconutMilkSmall"],
		["dates", 0.388],
		["matcha"],
	]),
];

/* ---------- Weekly trips ---------- */

/**
 * Two trips every week for fourteen months, on top of the receipts above. The
 * dashboard is about habits: what is bought week after week, what is new, what
 * stopped. Those only show in more receipts than are worth writing by hand.
 */
type Habit = {
	key: ProductKey;
	/** Bought again on the first trip after this many days. */
	every: number;
	/** How many, or about how many kg. */
	amount?: number;
	/** The first and last time, in days before the anchor. */
	from?: number;
	until?: number;
};

const once = (key: ProductKey, daysAgo: number): Habit => ({
	key,
	every: START,
	from: daysAgo,
});

const WEEKLY_TRIPS: readonly {
	store: StoreKey;
	/** Days before the anchor, in the week before it. */
	weekday: number;
	time: string;
	habits: readonly Habit[];
}[] = [
	{
		store: "larkmoor",
		weekday: 4,
		time: "18:20",
		habits: [
			{ key: "bananas", every: 7, amount: 1.1, from: 130 },
			{ key: "eggs", every: 14 },
			{ key: "kefir", every: 7, amount: 2, from: 73 },
			{ key: "thighs", every: 14 },
			{ key: "chicken", every: 21, amount: 0.62 },
			{ key: "salmon", every: 21, amount: 2 },
			{ key: "hake", every: 28 },
			{ key: "apples", every: 14, amount: 0.9 },
			{ key: "peppers", every: 14, amount: 0.55 },
			{ key: "broccoli", every: 14, amount: 0.48 },
			{ key: "courgettes", every: 21, amount: 0.6 },
			{ key: "tomatoes", every: 14, amount: 0.7 },
			{ key: "spinach", every: 21 },
			{ key: "avocados", every: 14 },
			{ key: "grapes", every: 28 },
			{ key: "oatDrink", every: 14, amount: 2 },
			{ key: "orangeJuice", every: 14 },
			{ key: "coffee", every: 28 },
			{ key: "walnuts", every: 28 },
			{ key: "cashews", every: 28 },
			{ key: "peanutButter", every: 28 },
			{ key: "cookies", every: 14, until: 100 },
			once("halloumi", 88),
			once("figs", 67),
			once("pomegranates", 60),
			once("gnocchi", 39),
			once("persimmons", 32),
			once("mangoes", 11),
		],
	},
	{
		store: "pennywren",
		weekday: 6,
		time: "12:35",
		habits: [
			{ key: "milk", every: 7, amount: 2 },
			{ key: "water", every: 14, amount: 6 },
			{ key: "yogurt", every: 14, amount: 2 },
			{ key: "mince", every: 28 },
			{ key: "pork", every: 28 },
			{ key: "tuna", every: 21, amount: 2 },
			{ key: "sardines", every: 28 },
			{ key: "oranges", every: 14, amount: 1.4 },
			{ key: "lemons", every: 21, amount: 0.35 },
			{ key: "mushrooms", every: 14 },
			{ key: "potatoes", every: 21, amount: 1.8 },
			{ key: "cola", every: 28, amount: 2 },
			{ key: "herbalTea", every: 56 },
			{ key: "almonds", every: 28 },
			{ key: "peanuts", every: 28 },
			{ key: "chocolate", every: 14 },
			{ key: "hummus", every: 21 },
			{ key: "pizza", every: 28 },
			{ key: "mozzarella", every: 14 },
			{ key: "kitchenRoll", every: 42 },
		],
	},
];

const OLDEST_WEEK = 62;
/** Weeks over which the first purchases are spread, so no trip gets them all. */
const SPREAD_WEEKS = 4;

/** No two weights off a scale are the same, and none is a round number. */
const weighed = (about: number, week: number): number =>
	Math.round(about * (0.82 + ((week * 0.618) % 1) * 0.36) * 1000 + 0.5) / 1000;

function weeklyReceipts(): SampleReceipt[] {
	return WEEKLY_TRIPS.flatMap(({ store, weekday, time, habits }) => {
		const last = new Map<ProductKey, number>();
		const trips: SampleReceipt[] = [];
		for (let week = OLDEST_WEEK; week >= 0; week--) {
			const daysAgo = week * 7 + weekday;
			const lines = habits.flatMap((habit, index): Line[] => {
				const { key, every, amount = 1, until = 0 } = habit;
				const spread = Math.min(index % SPREAD_WEEKS, every / 7 - 1);
				const { from = (OLDEST_WEEK + 1 - spread) * 7 } = habit;
				const isDue = (last.get(key) ?? daysAgo + every) - daysAgo >= every;
				if (!isDue || daysAgo > from || daysAgo < until) return [];
				last.set(key, daysAgo);
				const { unit }: Product = PRODUCTS[key];
				return [[key, unit ? weighed(amount, week) : amount]];
			});
			if (lines.length === 0) continue;
			trips.push({ id: `demo-${store}-${week}`, store, daysAgo, time, lines });
		}
		return trips;
	});
}

/** The saved receipts, oldest first. */
export const SAMPLE_RECEIPTS: readonly SampleReceipt[] = [
	...SINGLE_RECEIPTS,
	...weeklyReceipts(),
].sort((a, b) => b.daysAgo - a.daysAgo || a.time.localeCompare(b.time));

/** What the scan got wrong. The picture always shows the receipt as printed. */
type Misread =
	/** One line's price, so the lines no longer add up to the total. */
	| { kind: "price"; line: number; cents: number }
	/** The date, with its year and day swapped. */
	| { kind: "date" }
	/** Some lines' products, which their printed names speak against. */
	| { kind: "products"; read: Readonly<Record<number, ListedProductId>> };

type SampleReview = SampleReceipt & { misread?: Misread };

/** The receipts waiting in To review, in the order the list shows them. */
export const SAMPLE_REVIEWS: readonly SampleReview[] = [
	{
		id: "demo-review-4",
		store: "larkmoor",
		daysAgo: 1,
		time: "11:26",
		// Long enough for its photo to have to follow the list.
		lines: [
			["bananas", 0.942],
			["apples", 1.126],
			["tomatoes", 0.524],
			["avocados"],
			["broccoli", 0.488],
			["spinach"],
			["eggs"],
			["cheddar"],
			["kefir", 2],
			["salmon"],
			["thighs"],
			["spaghetti", 3],
			["gnocchi"],
			["oliveOil"],
			["walnuts"],
			["chocolate", 2, { offer: 60 }],
			["coffee"],
			["orangeJuice", 2],
		],
		misread: {
			kind: "products",
			read: { 8: "semi-skimmed-milk", 14: "almonds" },
		},
	},
	{
		id: "demo-review-1",
		store: "larkmoor",
		daysAgo: 2,
		time: "10:58",
		lines: [
			["milk", 2],
			["butter"],
			["orangeJuice"],
			["apples", 0.934],
			["mince"],
			["salad"],
		],
	},
	{
		id: "demo-review-2",
		store: "pennywren",
		daysAgo: 5,
		time: "18:33",
		lines: [
			["milk", 3],
			["spaghetti", 2],
			["choppedTomatoes", 4],
			["oliveOil"],
			["yogurt", 2],
			["bananas", 1.048],
		],
		// 6.99 read as 1.99.
		misread: { kind: "price", line: 3, cents: 199 },
	},
	{
		id: "demo-review-3",
		store: "fennelbrook",
		// Moved a day or more back when this one's date can't be misread; see
		// `reviewDay`.
		daysAgo: 3,
		time: "16:20",
		lines: [
			["eggs"],
			["tomatoes", 0.868],
			["carrots", 0.71],
			["potatoes", 1.64],
		],
		misread: { kind: "date" },
	},
	{
		id: "demo-review-5",
		store: "quillmere",
		daysAgo: 4,
		time: "09:12",
		lines: [["sourdough"], ["croissant", 2], ["cinnamonBun"]],
	},
];

/* ---------- Dates ---------- */

/**
 * The day the sample dates count back from: the latest Monday, in UTC. Moving
 * by whole weeks keeps the Saturday shops on Saturdays, and every sample date
 * falls before the anchor, so none is ever in the future.
 */
export function demoAnchor(now: Date = new Date()): Date {
	const midnight = Date.UTC(
		now.getUTCFullYear(),
		now.getUTCMonth(),
		now.getUTCDate(),
	);
	const daysSinceMonday = (now.getUTCDay() + 6) % 7;
	return new Date(midnight - daysSinceMonday * DAY_MS);
}

/** When a receipt with this offset was bought, for data anchored on `anchor`. */
export function sampleDate(
	{ daysAgo, time }: Pick<SampleReceipt, "daysAgo" | "time">,
	anchor: Date,
): Date {
	const [hours, minutes] = time.split(":").map(Number);
	return new Date(
		anchor.getTime() - daysAgo * DAY_MS + (hours * 60 + minutes) * 60 * 1000,
	);
}

/** `2026-12-19T10:58:00`: no offset, as an extraction gives it. */
function extractedDate(date: Date): string {
	return date.toISOString().slice(0, 19);
}

/** The date with its two-digit year and its day the wrong way round. */
function swapYearAndDay(iso: string): string {
	return `20${iso.slice(8, 10)}${iso.slice(4, 8)}${iso.slice(2, 4)}${iso.slice(10)}`;
}

/** Whether review catches this misread, and offers the printed date, all week. */
function swapIsCaught(printed: string, anchor: Date): boolean {
	const read = swapYearAndDay(printed);
	return [0, 7].every(
		(days) =>
			checkTransactionDatePlausibility(
				read,
				new Date(anchor.getTime() + days * DAY_MS),
			).suggestion === printed,
	);
}

/**
 * The days-ago a review is dated. A misread date only looks wrong on some days
 * (26 December 2026 swaps to itself), so that one moves back to the nearest
 * day where it does.
 */
function reviewDay(review: SampleReview, anchor: Date): number {
	if (review.misread?.kind !== "date") return review.daysAgo;
	for (let daysAgo = review.daysAgo; daysAgo < review.daysAgo + 7; daysAgo++) {
		const printed = extractedDate(sampleDate({ ...review, daysAgo }, anchor));
		if (swapIsCaught(printed, anchor)) return daysAgo;
	}
	return review.daysAgo;
}

/** What a misread date comes back as. */
function misreadDate(printed: string, anchor: Date): string {
	if (swapIsCaught(printed, anchor)) return swapYearAndDay(printed);
	// A two-digit year stops passing for a day in some Februaries and from 2032.
	// Ten years out always looks wrong; review just has no better date to offer.
	return `${Number(printed.slice(0, 4)) - 10}${printed.slice(4)}`;
}

/* ---------- Building a receipt ---------- */

/** What a store charged for a product that many days before the anchor. */
function shelfPrice(product: Product, store: StoreKey, daysAgo: number) {
	const step = product.prices[store]
		?.filter(([from]) => from >= daysAgo)
		.at(-1);
	if (!step) {
		throw new Error(`${product.name} has no price at ${store}.`);
	}
	return step[1];
}

function listed(product: Product) {
	const found = listedProduct(product.product);
	if (!found) throw new Error(`${product.product} isn't on the product list.`);
	return found;
}

function buildLine(
	[key, quantity = 1, options = {}]: Line,
	{ store, daysAgo }: SampleReceipt,
): SampleItem {
	const product: Product = PRODUCTS[key];
	const { category, subcategory, name: productType } = listed(product);
	const taxClass = product.tax ?? "A";
	const unitPriceCents = options.price ?? shelfPrice(product, store, daysAgo);
	const grossPriceCents = Math.round(unitPriceCents * quantity);
	const { offer = 0, card = 0 } = options;
	const discountCents = offer + card;
	return {
		rawName: product.name,
		quantity,
		unit: product.unit ?? "pieces",
		unitPriceCents,
		grossPriceCents,
		discountCents,
		totalPriceCents: grossPriceCents - discountCents,
		...(card > 0 && { loyaltyDiscountCents: card }),
		taxClass,
		taxRatePercent: TAX_RATE_PERCENT[taxClass],
		category,
		subcategory,
		productType,
		pantryRelevant: !isNotFood({ category, subcategory }),
	};
}

/** A receipt exactly as the paper would print it. */
export type PrintedReceipt = {
	id: string;
	store: { name: string; address: string };
	date: Date;
	items: SampleItem[];
	totalPaidCents: number;
};

function buildReceipt(sample: SampleReceipt, anchor: Date): PrintedReceipt {
	const items = sample.lines.map((line) => buildLine(line, sample));
	return {
		id: sample.id,
		store: STORES[sample.store],
		date: sampleDate(sample, anchor),
		items,
		totalPaidCents: items.reduce((sum, item) => sum + item.totalPriceCents, 0),
	};
}

/** Every saved sample receipt, dated from `anchor`. */
export function savedSamples(anchor: Date): PrintedReceipt[] {
	return SAMPLE_RECEIPTS.map((sample) => buildReceipt(sample, anchor));
}

function buildReview(review: SampleReview, anchor: Date): PrintedReceipt {
	const daysAgo = reviewDay(review, anchor);
	return {
		...buildReceipt(review, anchor),
		date: sampleDate({ ...review, daysAgo }, anchor),
	};
}

/** The sample receipt with this id as printed, or undefined for any other id. */
export function printedSample(
	id: string,
	anchor: Date,
): PrintedReceipt | undefined {
	const saved = SAMPLE_RECEIPTS.find((sample) => sample.id === id);
	if (saved) return buildReceipt(saved, anchor);
	const review = SAMPLE_REVIEWS.find((sample) => sample.id === id);
	return review && buildReview(review, anchor);
}

/** A receipt waiting in To review: what the scan read, misreads included. */
export type ScannedSample = {
	id: string;
	extracted: ExtractedReceipt;
	scannedAt: Date;
};

type ReadLine = Pick<
	ExtractedReceiptItem,
	"category" | "subcategory" | "productType" | "scanPick"
>;
const readLines = new Map<string, ReadLine>();

/**
 * A line whose product the scan got wrong, as it comes out of a real one. Kept,
 * as looking for what else it could be goes through the whole product list.
 */
function readAs(productId: ListedProductId, rawName: string): ReadLine {
	const key = `${productId}|${rawName}`;
	const known = readLines.get(key);
	if (known) return known;
	const product = listedProduct(productId);
	if (!product) throw new Error(`${productId} isn't on the product list.`);
	const { category, subcategory, name: productType } = product;
	const scanPick = pickOf(rawName, product);
	const line = { category, subcategory, productType, scanPick };
	readLines.set(key, line);
	return line;
}

export function scannedSamples(anchor: Date): ScannedSample[] {
	return SAMPLE_REVIEWS.map((review, index) => {
		const printed = buildReview(review, anchor);
		const { misread } = review;
		const items = printed.items.map((item, line) => ({
			...item,
			...(misread?.kind === "products" && misread.read[line]
				? readAs(misread.read[line], item.rawName)
				: // Right and sure: what `pickOf` makes of these names.
					{
						scanPick: { productId: PRODUCTS[review.lines[line][0]].product },
					}),
			...(misread?.kind === "price" &&
				misread.line === line && {
					unitPriceCents: misread.cents,
					grossPriceCents: misread.cents,
					totalPriceCents: misread.cents,
				}),
		}));
		const { totalPaidCents } = printed;
		const printedDate = extractedDate(printed.date);
		return {
			id: review.id,
			// The evening before the anchor, a minute apart to keep the order.
			scannedAt: sampleDate({ daysAgo: 1, time: `20:0${index}` }, anchor),
			extracted: {
				store: printed.store,
				receipt: {
					transactionDate:
						misread?.kind === "date"
							? misreadDate(printedDate, anchor)
							: printedDate,
					totalPaidCents,
					currency: "EUR",
					isPurchase: true,
					items,
					// Judged by the check a real scan goes through.
					reconciliation: reconcileReceipt({ totalPaidCents, items }),
				},
			},
		};
	});
}
