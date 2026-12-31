import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";

interface ExitDemoFormProps {
	className: string;
	/** An icon before the label. */
	icon?: ReactNode;
}

/**
 * The Exit demo button, in the demo bar and the account menu. A POST rather than
 * a link, because leaving also has to empty the client loader cache (see the
 * root `clientMiddleware`).
 */
export function ExitDemoForm({ className, icon }: ExitDemoFormProps) {
	const navigation = useNavigation();
	// Stays true through the redirect, until the home page has loaded.
	const exiting =
		navigation.state !== "idle" && navigation.formAction === "/demo";
	return (
		<Form method="post" action="/demo">
			<button
				type="submit"
				disabled={exiting}
				className={`cursor-pointer ${className}`}
			>
				{icon}
				{exiting ? "Exiting…" : "Exit demo"}
			</button>
		</Form>
	);
}
