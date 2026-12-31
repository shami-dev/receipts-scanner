import {
	type CategoryId,
	subcategoryById,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/**
 * How the new pages draw and group what was bought: the eight food groups, the
 * drawing a product gets, its colour in the fruit and veg stripes, and the few
 * other things a card needs to know that no receipt says.
 *
 * Products are named by their id on the product list. A product saved before
 * the list, or added by someone, has no such id, so its name is tried instead
 * (`foodKey`): most ids are the name in lower case. Anything not named here
 * still works: it gets its group's drawing.
 */

/* ---------- Groups ---------- */

export const FOOD_GROUPS = {
	meat: "Meat and fish",
	fruit: "Fruit and veg",
	dairy: "Dairy and eggs",
	bread: "Bread and pantry",
	ready: "Ready meals",
	snacks: "Snacks",
	drinks: "Drinks",
	household: "Household",
	other: "Other",
} as const;

export type FoodGroup = keyof typeof FOOD_GROUPS;

/** The colour role of each group (`styles/roles.css`). */
export const FOOD_GROUP_COLOR: Record<FoodGroup, string> = {
	meat: "var(--role-food-meat)",
	fruit: "var(--role-food-fruit)",
	dairy: "var(--role-food-dairy)",
	bread: "var(--role-food-bread)",
	ready: "var(--role-food-ready)",
	snacks: "var(--role-food-snacks)",
	drinks: "var(--role-food-drinks)",
	household: "var(--role-food-household)",
	other: "var(--role-rule)",
};

const GROUP_OF_CATEGORY: Record<CategoryId, FoodGroup> = {
	PRODUCE: "fruit",
	MEAT_SEAFOOD: "meat",
	DAIRY: "dairy",
	BAKERY: "bread",
	PANTRY: "bread",
	DELI: "ready",
	FROZEN: "ready",
	SNACKS: "snacks",
	NUTRITION: "snacks",
	BEVERAGES: "drinks",
	BABY: "other",
	OTHER: "other",
};

/** Subcategories that belong elsewhere than the rest of their category. */
const GROUP_OF_SUBCATEGORY: Record<string, FoodGroup> = {
	"Frozen Fruit & Vegetables": "fruit",
	"Frozen Meat & Fish": "meat",
	"Frozen Bread & Pastry": "bread",
	"Ice Cream & Frozen Desserts": "snacks",
	"Cookies & Biscuits": "snacks",
	"Cakes & Pastries": "snacks",
	"Plant-Based Meat": "bread",
	"Not Food": "household",
};

export function foodGroupOf(subcategoryId: string): FoodGroup {
	const place = subcategoryById(subcategoryId);
	if (!place) return "other";
	return GROUP_OF_SUBCATEGORY[place.name] ?? GROUP_OF_CATEGORY[place.category];
}

/* ---------- Products ---------- */

/** What two purchases of one product share, whoever filed it and when. */
export const foodKey = (productName: string): string =>
	subcategoryKey(productName);

/** `{ apple: "apples quinces" }` → each id with its key. */
function byId<Value extends string>(
	lists: Partial<Record<Value, string>>,
): ReadonlyMap<string, Value> {
	return new Map(
		(Object.entries(lists) as [Value, string][]).flatMap(([value, ids]) =>
			ids
				.trim()
				.split(/\s+/)
				.map((id): [string, Value] => [id, value]),
		),
	);
}

/** Every drawing in `assets/pictures/foods.svg`. */
export const FOOD_PICTURES = [
	"almond",
	"apple",
	"avocado",
	"bag",
	"banana",
	"blueberry",
	"brazilnut",
	"bread",
	"broccoli",
	"butter",
	"carrot",
	"cashew",
	"celery",
	"cheese",
	"cherry",
	"cherrytomato",
	"chestnut",
	"chocolate",
	"cocomilk",
	"coconut",
	"coffee",
	"cola",
	"cookie",
	"courgette",
	"cow",
	"crisps",
	"croissant",
	"cucumber",
	"darkjar",
	"doughnut",
	"drumstick",
	"egg",
	"eggwhite",
	"fig",
	"garlic",
	"grape",
	"hazelnut",
	"hen",
	"honey",
	"icecream",
	"jar",
	"juice",
	"kiwi",
	"leaf",
	"lemon",
	"lime",
	"macadamia",
	"mango",
	"melon",
	"milk",
	"mushroom",
	"oat",
	"oil",
	"onion",
	"orange",
	"papaya",
	"pasta",
	"peach",
	"peanut",
	"pear",
	"peas",
	"pecan",
	"pepper",
	"persimmon",
	"pineapple",
	"pistachio",
	"pizza",
	"plumtomato",
	"pomegranate",
	"potato",
	"radish",
	"redfish",
	"rice",
	"roll",
	"salmon",
	"sausage",
	"soap",
	"steak",
	"strawberry",
	"tea",
	"tin",
	"tomato",
	"tray",
	"tub",
	"walnut",
	"water",
	"whitefish",
	"yoghurt",
] as const;

export type FoodPicture = (typeof FOOD_PICTURES)[number];

const GROUP_PICTURE: Record<FoodGroup, FoodPicture> = {
	meat: "steak",
	fruit: "leaf",
	dairy: "cheese",
	bread: "jar",
	ready: "tray",
	snacks: "cookie",
	drinks: "water",
	household: "soap",
	other: "bag",
};

/** Drawing → the products it stands for. */
export const PICTURE_PRODUCTS: Partial<Record<FoodPicture, string>> = {
	apple: "apples quinces",
	avocado: "avocados guacamole",
	bag: "carrier-bags bin-bags flour wholemeal-flour almond-flour oat-flour gluten-free-flour tapioca-and-cassava-flour cornflour sugar brown-sugar icing-sugar baking-powder yeast breadcrumbs food-hamper",
	banana: "bananas plantains dried-banana",
	blueberry:
		"blueberries blackberries currants-and-gooseberries berries frozen-berries frozen-fruit goji-berries",
	bread:
		"bread sliced-bread wholemeal-bread rye-bread sourdough-bread seeded-bread corn-bread gluten-free-bread protein-bread baguettes bread-rolls burger-buns hot-dog-buns brioche-and-milk-rolls ciabatta-and-focaccia bagels garlic-bread tortilla-wraps pitta-bread naan taco-shells flatbread toasts crispbread croutons breadsticks sandwiches frozen-bread pastry-dough pizza-dough frozen-dough",
	broccoli: "broccoli cauliflower frozen-broccoli",
	butter: "butter margarine ghee lard-and-other-fats halva tofu tempeh seitan",
	carrot: "carrots parsnips",
	celery: "celery leeks spring-onions asparagus fennel chard pak-choi rhubarb",
	cherry: "cherries dried-cranberries",
	cherrytomato: "cherry-tomatoes",
	chocolate:
		"dark-chocolate milk-chocolate white-chocolate chocolate chocolate-bars chocolates chocolate-eggs baking-chocolate protein-bars cereal-bars fruit-and-nut-bars energy-bars-and-gels brownies",
	cocomilk: "coconut-milk coconut-drink",
	coconut: "coconuts desiccated-coconut coconut-water",
	coffee:
		"coffee coffee-beans ground-coffee coffee-capsules instant-coffee barley-and-chicory-drinks iced-coffee coffee-to-go cocoa-powder hot-chocolate",
	cola: "cola soft-drinks energy-drinks kvass beer alcohol-free-beer balsamic-vinegar",
	courgette: "courgettes okra",
	crisps:
		"crisps tortilla-chips popcorn pretzels vegetable-crisps corn-snacks prawn-crackers pork-scratchings seaweed-snacks savoury-snacks",
	croissant:
		"croissants pastries savoury-pastries frozen-croissants-and-pastries custard-tarts tarts-and-pies quiches-and-savoury-pies frozen-savoury-pastries dumplings",
	cucumber: "cucumbers pickles",
	darkjar:
		"miso soy-sauce olives chocolate-spread jam quince-paste curry-paste-and-sauce capers dulce-de-leche",
	doughnut: "doughnuts",
	drumstick:
		"chicken-legs-and-thighs chicken-breast chicken-wings whole-chicken chicken-mince chicken breaded-chicken chicken-burgers turkey-breast turkey-mince turkey duck quail poultry roast-chicken frozen-chicken frozen-nuggets sliced-turkey-and-chicken",
	egg: "eggs boiled-eggs quail-eggs",
	eggwhite: "egg-whites liquid-egg mayonnaise",
	fig: "figs dried-figs prunes dates",
	garlic: "garlic shallots",
	grape: "grapes raisins",
	honey: "honey maple-syrup syrup mustard",
	icecream: "ice-cream ice-lollies sorbet frozen-yogurt frozen-desserts mochi",
	juice: "orange-juice apple-juice fruit-juice vegetable-juice smoothies",
	kiwi: "kiwis",
	leaf: "lettuce rocket spinach lamb-s-lettuce watercress chicory mixed-salad-leaves frozen-spinach",
	lemon: "lemons lemon-juice lemonade",
	lime: "limes",
	mango: "mangoes dried-mango",
	melon: "watermelon melon",
	milk: "milk whole-milk semi-skimmed-milk skimmed-milk lactose-free-milk goat-s-milk protein-milk flavoured-milk buttermilk cream sour-cream whipped-cream plant-based-cream evaporated-milk",
	mushroom:
		"mushrooms oyster-mushrooms shiitake-mushrooms dried-mushrooms dried-shiitake dried-porcini frozen-mushrooms",
	oat: "oat-drink soya-drink almond-drink rice-drink plant-drink oats porridge granola muesli breakfast-cereal bran-and-wheat-germ",
	oil: "olive-oil sunflower-oil vegetable-oil coconut-oil sesame-oil specialty-oils vinegar red-wine white-wine rose-wine vinho-verde sparkling-wine port-and-fortified-wine wine sangria alcohol-free-wine",
	onion: "onions",
	orange: "oranges mandarins grapefruit orange-soda",
	papaya: "papaya",
	pasta:
		"pasta spaghetti tagliatelle-and-egg-pasta lasagne-sheets soup-pasta wholewheat-pasta gluten-free-pasta lentil-and-pea-pasta fresh-pasta gnocchi noodles rice-noodles",
	peach: "peaches nectarines apricots dried-apricots",
	peanut: "peanuts",
	pear: "pears",
	peas: "peas frozen-peas edamame green-beans broad-beans frozen-green-beans frozen-mixed-vegetables frozen-vegetables lentils split-peas mung-beans",
	pepper: "peppers padron-peppers chillies roasted-peppers",
	persimmon: "persimmons",
	pineapple: "pineapple",
	pizza: "frozen-pizza chilled-pizza",
	plumtomato: "canned-tomatoes passata ketchup tomato-paste pasta-sauce",
	pomegranate: "pomegranates",
	potato: "potatoes sweet-potatoes frozen-chips cassava yams ginger",
	radish: "radishes beetroot turnips",
	redfish:
		"mackerel horse-mackerel sardines trout tuna-steaks swordfish smoked-fish",
	rice: "rice basmati-rice jasmine-rice brown-rice risotto-rice sushi-rice wild-and-black-rice quinoa millet buckwheat bulgur couscous polenta barley spelt semolina grains rice-and-corn-cakes",
	roll: "paper-products",
	salmon: "salmon smoked-salmon frozen-salmon sushi",
	sausage:
		"frankfurters fresh-sausages chorizo smoked-sausage alheira farinheira black-pudding salami plant-based-sausages",
	strawberry: "strawberries raspberries",
	tea: "black-tea green-tea matcha herbal-tea tea iced-tea kombucha",
	tin: "canned-tuna canned-sardines canned-mackerel canned-salmon anchovies canned-seafood fish-spread canned-fish canned-corn canned-beans baked-beans canned-chickpeas canned-lentils canned-peas canned-mushrooms canned-vegetables canned-fruit canned-meat",
	tomato: "tomatoes tomato-salsa",
	tray: "ready-meals frozen-ready-meals frozen-lasagne hot-meals soup fresh-soup side-dishes canned-meals pasta-pots instant-noodles",
	tub: "cottage-cheese cream-cheese fresh-cheese ricotta mascarpone quark skyr protein-pudding pudding mousse rice-pudding jelly chilled-desserts hummus tzatziki-and-dips",
	water: "still-water sparkling-water flavoured-water tonic-water",
	whitefish:
		"fish fresh-cod hake sea-bass sea-bream sole monkfish turbot meagre grouper scabbardfish tilapia-and-pangasius salt-cod dried-and-salted-fish frozen-hake frozen-cod frozen-fish fish-fingers",
	yoghurt:
		"yogurt natural-yogurt greek-yogurt flavoured-yogurt drinking-yogurt protein-yogurt lactose-free-yogurt kefir petit-suisse plant-based-yogurt",
	// Nuts also have a card of their own.
	almond: "almonds",
	walnut: "walnuts mixed-nuts",
	cashew: "cashews",
	pistachio: "pistachios",
	pecan: "pecans",
	hazelnut: "hazelnuts",
	macadamia: "macadamia-nuts",
	brazilnut: "brazil-nuts",
	chestnut: "chestnuts",
};

const PICTURES = byId(PICTURE_PRODUCTS);

/** The drawing for a product, or its group's when it has none of its own. */
export function foodPicture(
	productName: string,
	group: FoodGroup,
): FoodPicture {
	return PICTURES.get(foodKey(productName)) ?? GROUP_PICTURE[group];
}

/* ---------- Kinds: what the cards about food count together ---------- */

export type FoodKind =
	| "poultry"
	| "red-meat"
	| "red-fish"
	| "white-fish"
	| "water"
	| "milk"
	| "kefir"
	| "oat-drink"
	| "plant-drink"
	| "juice"
	| "cola"
	| "soft-drink"
	| "beer"
	| "wine"
	| "tea"
	| "coffee"
	| "egg"
	| NutKind;

export type NutKind =
	| "peanut"
	| "almond"
	| "walnut"
	| "cashew"
	| "pistachio"
	| "pecan"
	| "hazelnut"
	| "macadamia"
	| "brazilnut"
	| "chestnut";

export const KIND_PRODUCTS: Partial<Record<FoodKind, string>> = {
	poultry:
		"chicken-breast chicken-legs-and-thighs chicken-wings whole-chicken chicken-mince chicken breaded-chicken chicken-burgers turkey-breast turkey-mince turkey duck quail poultry roast-chicken frozen-chicken frozen-nuggets sliced-turkey-and-chicken",
	"red-meat":
		"beef beef-steaks beef-roast stewing-beef beef-mince veal burgers meatballs pork pork-chops pork-loin pork-steaks pork-ribs pork-belly pork-mince mixed-mince lamb goat rabbit game fresh-sausages meat frozen-burgers bacon chorizo smoked-sausage black-pudding salami cured-ham ham mortadella",
	"red-fish":
		"salmon trout tuna-steaks sardines mackerel horse-mackerel swordfish smoked-salmon canned-tuna canned-sardines canned-mackerel canned-salmon anchovies frozen-salmon",
	"white-fish":
		"fish fresh-cod hake sea-bass sea-bream sole monkfish turbot meagre grouper scabbardfish tilapia-and-pangasius salt-cod frozen-hake frozen-cod frozen-fish fish-fingers",
	water: "still-water sparkling-water flavoured-water",
	milk: "milk whole-milk semi-skimmed-milk skimmed-milk lactose-free-milk goat-s-milk protein-milk flavoured-milk",
	kefir: "kefir",
	"oat-drink": "oat-drink",
	"plant-drink": "soya-drink almond-drink coconut-drink rice-drink plant-drink",
	juice: "orange-juice apple-juice fruit-juice vegetable-juice smoothies",
	cola: "cola",
	"soft-drink":
		"orange-soda lemonade iced-tea tonic-water ginger-ale kombucha kvass soft-drinks energy-drinks sports-drinks coconut-water",
	beer: "beer cider alcohol-free-beer",
	wine: "red-wine white-wine rose-wine vinho-verde sparkling-wine wine sangria alcohol-free-wine",
	tea: "black-tea green-tea matcha herbal-tea tea",
	coffee: "coffee coffee-beans ground-coffee coffee-capsules instant-coffee",
	egg: "eggs boiled-eggs",
	peanut: "peanuts peanut-butter",
	almond: "almonds",
	walnut: "walnuts",
	cashew: "cashews",
	pistachio: "pistachios",
	pecan: "pecans",
	hazelnut: "hazelnuts",
	macadamia: "macadamia-nuts",
	brazilnut: "brazil-nuts",
	chestnut: "chestnuts",
};

const KINDS = byId(KIND_PRODUCTS);

export const foodKind = (productName: string): FoodKind | null =>
	KINDS.get(foodKey(productName)) ?? null;

/* ---------- Colours of the fruit and veg stripes ---------- */

export const STRIPE_COLORS: Readonly<Record<string, string>> = {
	apples: "#d62f41",
	pears: "#bcc94a",
	bananas: "#ffd43b",
	plantains: "#c9b23a",
	oranges: "#ff9a1f",
	mandarins: "#ff8519",
	lemons: "#ffe45c",
	limes: "#a9d42c",
	grapefruit: "#ff8f7a",
	strawberries: "#ec3750",
	blueberries: "#4a5fb0",
	raspberries: "#e2436b",
	blackberries: "#4b2f63",
	"currants-and-gooseberries": "#a3203f",
	berries: "#8f3f8f",
	cherries: "#a81733",
	grapes: "#7d4b97",
	peaches: "#ffab78",
	nectarines: "#f4744f",
	apricots: "#ffa24f",
	plums: "#7b3a73",
	kiwis: "#8fb83a",
	pineapple: "#f6c945",
	mangoes: "#ffb430",
	papaya: "#ff9a56",
	"passion-fruit": "#8a4a7d",
	melon: "#dfe08a",
	watermelon: "#f2596f",
	pomegranates: "#b8274d",
	figs: "#6d3f76",
	persimmons: "#f56a1c",
	quinces: "#e3cf3f",
	loquats: "#f7a83c",
	lychees: "#e46c7c",
	"dragon-fruit": "#e0317e",
	physalis: "#f59a23",
	coconuts: "#8a6244",
	avocados: "#5d7d39",
	rhubarb: "#d9486a",
	tomatoes: "#e8432c",
	"cherry-tomatoes": "#f0533a",
	cucumbers: "#58a65c",
	peppers: "#f4b019",
	"padron-peppers": "#4d8a34",
	chillies: "#d3221f",
	aubergines: "#4d2f5e",
	courgettes: "#73ab4c",
	pumpkin: "#f08a24",
	carrots: "#ff7a26",
	potatoes: "#caa468",
	"sweet-potatoes": "#e08345",
	onions: "#d09a5b",
	"spring-onions": "#9fce7c",
	shallots: "#b9717a",
	leeks: "#a5cc82",
	garlic: "#e2d3bd",
	ginger: "#d3b27a",
	broccoli: "#3f9142",
	cauliflower: "#e8dcb8",
	cabbage: "#9ac77a",
	kale: "#2f6b3c",
	"brussels-sprouts": "#7cb04a",
	"pak-choi": "#a9d48a",
	chard: "#3c8a4a",
	"turnip-greens": "#4a8f3c",
	turnips: "#d9b6cf",
	beetroot: "#8e2350",
	radishes: "#d9285a",
	celery: "#a5cc6a",
	fennel: "#cfe3a8",
	asparagus: "#7fae4e",
	artichokes: "#7f9a63",
	"green-beans": "#4fa048",
	peas: "#6fb543",
	"broad-beans": "#8fbf55",
	"corn-on-the-cob": "#ffd23f",
	mushrooms: "#cdb9a2",
	"oyster-mushrooms": "#c4b09a",
	"shiitake-mushrooms": "#9a7450",
	parsley: "#3f8f3a",
	coriander: "#4c9a3c",
	basil: "#3b8a35",
	mint: "#57b06a",
	lettuce: "#a4d05f",
	rocket: "#5e9e3e",
	spinach: "#2c7a3c",
	"lamb-s-lettuce": "#4f9444",
	watercress: "#3a8444",
	chicory: "#dfe6a0",
	"mixed-salad-leaves": "#90c553",
	"salad-kits": "#a9cf63",
	"frozen-peas": "#6fb543",
	"frozen-spinach": "#2c7a3c",
	"frozen-broccoli": "#3f9142",
	"frozen-green-beans": "#4fa048",
	"frozen-mixed-vegetables": "#7fae52",
	"frozen-vegetables": "#5fa05a",
	"frozen-berries": "#8f3f8f",
	"frozen-fruit": "#8a4a93",
	"frozen-chips": "#ecc262",
	edamame: "#86bd4b",
};

const PLAIN_GREEN = "#8aa36b";

/** Its colour among the fruit and veg, and in a card about two of them. */
export const stripeColor = (productName: string): string =>
	STRIPE_COLORS[foodKey(productName)] ?? PLAIN_GREEN;

/* ---------- Too ordinary to be news ---------- */

/** Bought nearly every time in most homes, so no card calls it a habit. */
export const EVERYDAY_PRODUCTS =
	"potatoes onions garlic eggs boiled-eggs milk whole-milk semi-skimmed-milk skimmed-milk lactose-free-milk butter margarine bread sliced-bread wholemeal-bread rye-bread sourdough-bread seeded-bread corn-bread gluten-free-bread baguettes bread-rolls flatbread still-water sparkling-water salt sugar flour";

const EVERYDAY = new Set(EVERYDAY_PRODUCTS.split(" "));

export const isEveryday = (productName: string): boolean =>
	EVERYDAY.has(foodKey(productName));

/** Names too long for a small card, as the card says them. */
export const SHORT_NAMES: Readonly<Record<string, string>> = {
	"mixed-salad-leaves": "Salad leaves",
	"semi-skimmed-milk": "Milk",
	"chicken-legs-and-thighs": "Chicken legs",
	"tilapia-and-pangasius": "Tilapia",
	"frozen-mixed-vegetables": "Frozen veg mix",
	"frozen-vegetables": "Frozen veg",
	"lentil-and-pea-pasta": "Lentil pasta",
	"tagliatelle-and-egg-pasta": "Tagliatelle",
	"macadamia-nuts": "Macadamias",
	"frozen-ready-meals": "Frozen meals",
	"brioche-and-milk-rolls": "Milk rolls",
	"frozen-croissants-and-pastries": "Frozen pastries",
};

export const shortFoodName = (productName: string): string =>
	SHORT_NAMES[foodKey(productName)] ?? productName;
