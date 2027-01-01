import makers from "~/assets/pictures/makers.svg?no-inline";
import scenes from "~/assets/pictures/scenes.svg?no-inline";

/** The larger drawings of the public pages, by width and height. */
const SCENES = {
	photo: [360, 210],
	pdf: [360, 180],
	post: [360, 180],
	scales: [340, 190],
	wall: [392, 202],
	street: [1984, 252],
} as const;

/** Drawn in the theme's own colours, which it takes from the page. */
export function SceneDrawing({
	name,
	className,
}: {
	name: keyof typeof SCENES;
	className?: string;
}) {
	const [width, height] = SCENES[name];
	return (
		<svg
			viewBox={`0 0 ${width} ${height}`}
			aria-hidden="true"
			className={className}
		>
			<use href={`${scenes}#${name}`} />
		</svg>
	);
}

/**
 * The makers' own logos, in the version each has for the theme. The `plain`
 * ones are one shape in the colour of the text.
 */
export type Maker =
	| "reactrouter"
	| "typescript"
	| "turso"
	| "drizzle"
	| "betterauth"
	| "tailwind"
	| "daisyui"
	| "vercel"
	| "github"
	| "plain-turso"
	| "plain-vercel"
	| "plain-cloudinary"
	| "plain-openai"
	| "plain-resend";

/** As large as its box says; it keeps its own proportions inside. */
export function MakerLogo({
	maker,
	className,
}: {
	maker: Maker;
	className?: string;
}) {
	return (
		<svg aria-hidden="true" className={`maker ${className ?? ""}`}>
			<use href={`${makers}#${maker}`} />
		</svg>
	);
}
