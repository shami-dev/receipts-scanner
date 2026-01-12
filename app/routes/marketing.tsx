import type { Route } from "./+types/marketing";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: "New Receipts Scanner App" },
		{
			name: "description",
			content: "Welcome to the Receipts Scanner Web App!",
		},
	];
}

export default function Marketing() {
	return <div>Welcome to the Receipts Scanner Web App!</div>;
}
