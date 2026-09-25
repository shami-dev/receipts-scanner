import { Link } from "react-router";

export function meta() {
	return [{ title: "Page not found · Receipts Scanner" }];
}

export default function NotFound() {
	return (
		<main className="min-h-screen flex flex-col items-center justify-center px-4 text-center">
			<h1 className="text-4xl font-bold mb-4">Page not found</h1>
			<p className="text-muted-foreground mb-6">
				The page you&apos;re looking for doesn&apos;t exist or may have been
				moved.
			</p>
			<Link to="/" className="btn btn-primary">
				Go back to homepage
			</Link>
		</main>
	);
}
