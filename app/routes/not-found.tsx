import { Link } from "react-router";

export default function NotFound() {
	return (
		<main className="min-h-screen flex flex-col items-center justify-center px-4 text-center">
			<h1 className="text-4xl font-bold mb-4">Page not found</h1>
			<p className="text-muted-foreground mb-6">
				The page you&apos;re looking for doesn&apos;t exist or may have been
				moved.
			</p>
			<Link
				to="/"
				className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
			>
				Go back to homepage
			</Link>
		</main>
	);
}
