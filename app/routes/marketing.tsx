import { Link } from "react-router";

import {
	ChartBarIcon,
	CloudArrowUpIcon,
	SparkleIcon,
} from "~/components/icons";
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
		icon: <CloudArrowUpIcon className="w-8 h-8" aria-hidden />,
	},
	{
		title: "AI extraction",
		description:
			"Totals, dates, and merchant info are extracted automatically so you don’t type a thing.",
		icon: <SparkleIcon className="w-8 h-8" aria-hidden />,
	},
	{
		title: "Spend overview",
		description:
			"See total spent and receipt count at a glance. Spot duplicates and keep records in one place.",
		icon: <ChartBarIcon className="w-8 h-8" aria-hidden />,
	},
];

export default function Marketing() {
	return (
		<div className="min-h-screen bg-base-100">
			{/* Simple header */}
			<header className="border-b border-hairline bg-base-100/80 backdrop-blur-sm sticky top-0 z-10">
				<nav className="container mx-auto px-4 py-4 flex items-center justify-between">
					<Link
						to="/"
						className="text-xl font-semibold text-primary transition-colors hover:opacity-80"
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
			<section className="border-t border-hairline bg-base-200/50">
				<div className="container mx-auto px-4 py-16 md:py-20">
					<h2 className="text-2xl md:text-3xl font-bold text-center text-base-content mb-12">
						Why use Receipts Scanner?
					</h2>
					<div className="grid md:grid-cols-3 gap-8 md:gap-10 max-w-4xl mx-auto">
						{benefits.map((b) => (
							<div
								key={b.title}
								className="card bg-base-100 shadow-sm border border-hairline"
							>
								<div className="card-body items-center text-center">
									<div className="text-primary mb-2">{b.icon}</div>
									<h3 className="card-title text-lg">{b.title}</h3>
									<p className="text-base-content/70 text-base leading-relaxed">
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

			<footer className="border-t border-hairline py-6 text-center text-sm text-base-content/70">
				<Link to="/" className="hover:text-base-content transition-colors">
					Receipts Scanner
				</Link>
			</footer>
		</div>
	);
}
