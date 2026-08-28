import { Link } from "react-router";

import type { Route } from "./+types/marketing";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: "Receipts Scanner — Scan, Extract & Track Receipts" },
		{
			name: "description",
			content:
				"Upload receipt PDFs, extract totals with AI, and track your spending. Simple receipt scanning for individuals and small teams.",
		},
	];
}

const benefits = [
	{
		title: "Upload & scan",
		description:
			"Drop in receipts—PDFs or photos, one at a time or five at once. We handle the rest with secure cloud storage.",
		icon: (
			<svg
				className="w-8 h-8"
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
				aria-hidden
			>
				<title>Upload</title>
				<path
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={2}
					d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
				/>
			</svg>
		),
	},
	{
		title: "AI extraction",
		description:
			"Totals, dates, and merchant info are extracted automatically so you don’t type a thing.",
		icon: (
			<svg
				className="w-8 h-8"
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
				aria-hidden
			>
				<title>AI extraction</title>
				<path
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={2}
					d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
				/>
			</svg>
		),
	},
	{
		title: "Spend overview",
		description:
			"See total spent and receipt count at a glance. Spot duplicates and keep records in one place.",
		icon: (
			<svg
				className="w-8 h-8"
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
				aria-hidden
			>
				<title>Spend overview</title>
				<path
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={2}
					d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
				/>
			</svg>
		),
	},
];

export default function Marketing() {
	return (
		<div className="min-h-screen bg-base-100">
			{/* Simple header */}
			<header className="border-b border-base-300 bg-base-100/80 backdrop-blur-sm sticky top-0 z-10">
				<nav className="container mx-auto px-4 py-4 flex items-center justify-between">
					<Link
						to="/"
						className="text-xl font-semibold text-primary hover:text-primary-focus transition-colors"
					>
						Receipts Scanner
					</Link>
					<div className="flex items-center gap-3">
						<Link to="/login" className="btn btn-ghost btn-sm">
							Log in
						</Link>
						<Link to="/register" className="btn btn-primary btn-sm">
							Get started
						</Link>
					</div>
				</nav>
			</header>

			{/* Hero */}
			<section className="container mx-auto px-4 py-16 md:py-24 text-center">
				<h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-base-content tracking-tight max-w-3xl mx-auto">
					Scan receipts. Extract totals. Track spending.
				</h1>
				<p className="mt-6 text-lg md:text-xl text-base-content/70 max-w-2xl mx-auto">
					Upload PDF receipts and let AI pull out the numbers. One dashboard for
					all your spending—no manual data entry.
				</p>
				<div className="mt-10 flex flex-wrap items-center justify-center gap-4">
					<Link to="/register" className="btn btn-primary btn-lg">
						Start for free
					</Link>
					<Link to="/login" className="btn btn-outline btn-lg">
						Log in
					</Link>
				</div>
			</section>

			{/* Benefits */}
			<section className="border-t border-base-300 bg-base-200/50">
				<div className="container mx-auto px-4 py-16 md:py-20">
					<h2 className="text-2xl md:text-3xl font-bold text-center text-base-content mb-12">
						Why use Receipts Scanner?
					</h2>
					<div className="grid md:grid-cols-3 gap-8 md:gap-10 max-w-4xl mx-auto">
						{benefits.map((b) => (
							<div
								key={b.title}
								className="card bg-base-100 shadow-sm border border-base-300"
							>
								<div className="card-body items-center text-center">
									<div className="text-primary mb-2">{b.icon}</div>
									<h3 className="card-title text-lg">{b.title}</h3>
									<p className="text-base-content/70 text-sm leading-relaxed">
										{b.description}
									</p>
								</div>
							</div>
						))}
					</div>
				</div>
			</section>

			{/* Bottom CTA */}
			<section className="container mx-auto px-4 py-16 md:py-20 text-center">
				<h2 className="text-2xl md:text-3xl font-bold text-base-content">
					Ready to simplify your receipts?
				</h2>
				<p className="mt-3 text-base-content/70 max-w-md mx-auto">
					Create a free account and upload your first receipt in under a minute.
				</p>
				<div className="mt-8">
					<Link to="/register" className="btn btn-primary btn-lg">
						Create free account
					</Link>
				</div>
			</section>

			<footer className="border-t border-base-300 py-6 text-center text-sm text-base-content/60">
				<Link to="/" className="hover:text-base-content transition-colors">
					Receipts Scanner
				</Link>
			</footer>
		</div>
	);
}
