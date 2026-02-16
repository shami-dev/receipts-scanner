import { Link, redirect, useSearchParams } from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import { getTotalsForUser } from "~/lib/receipts.server";

import type { Route } from "./+types/dashboard";

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}
	const { totalSpentCents, receiptCount } = await getTotalsForUser(
		session.user.id,
	);
	return {
		user: session.user,
		totalSpentCents,
		receiptCount,
	};
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const { user } = loaderData;
	const [searchParams] = useSearchParams();

	const allDuplicates = searchParams.get("all_duplicates") === "1";
	const duplicatesSkipped = searchParams.get("duplicates_skipped") === "1";
	const duplicateFromReview = searchParams.get("duplicate") === "1";
	const filesParam = searchParams.get("files");
	const duplicateFiles = filesParam ? filesParam.split(",") : [];

	async function handleSignOut() {
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					window.location.href = "/";
				},
			},
		});
	}

	return (
		<div className="min-h-screen p-4">
			<nav className="navbar bg-base-200 rounded-lg mb-6">
				<div className="flex-1">
					<Link to="/" className="btn btn-ghost text-xl">
						Receipts Scanner
					</Link>
				</div>
				<div className="flex-none gap-2">
					<span className="text-sm text-base-content/70">
						{user?.name ?? user?.email}
					</span>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<main className="container mx-auto">
				{allDuplicates && duplicateFiles.length > 0 && (
					<div className="alert alert-info mb-6">
						<svg
							xmlns="http://www.w3.org/2000/svg"
							fill="none"
							viewBox="0 0 24 24"
							className="stroke-current shrink-0 w-6 h-6"
							aria-label="Info icon"
						>
							<title>Info</title>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth="2"
								d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<div>
							<h3 className="font-bold">All files were duplicates</h3>
							<div className="text-sm">
								{duplicateFiles.length === 1
									? "This file was already uploaded:"
									: "These files were already uploaded:"}
								<ul className="list-disc list-inside mt-1">
									{duplicateFiles.map((file) => (
										<li key={file}>{file}</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				)}

				{duplicateFromReview && (
					<div className="alert alert-info mb-6">
						<span>
							This receipt was already uploaded. It was not saved again.
						</span>
					</div>
				)}

				{duplicatesSkipped && duplicateFiles.length > 0 && (
					<div className="alert alert-warning mb-6">
						<svg
							xmlns="http://www.w3.org/2000/svg"
							className="stroke-current shrink-0 h-6 w-6"
							fill="none"
							viewBox="0 0 24 24"
							aria-label="Warning icon"
						>
							<title>Warning</title>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth="2"
								d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
							/>
						</svg>
						<div>
							<h3 className="font-bold">Some duplicates skipped</h3>
							<div className="text-sm">
								{duplicateFiles.length === 1
									? "This file was already uploaded and was skipped:"
									: "These files were already uploaded and were skipped:"}
								<ul className="list-disc list-inside mt-1">
									{duplicateFiles.map((file) => (
										<li key={file}>{file}</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				)}

				<h1 className="text-2xl font-bold mb-4">Dashboard</h1>
				<p className="text-base-content/70 mb-6">
					Welcome back, {user?.name ?? user?.email}! You are signed in.
				</p>

				<div className="stats shadow bg-base-200 mb-6">
					<div className="stat">
						<div className="stat-title">Total spent</div>
						<div className="stat-value text-primary">
							{new Intl.NumberFormat("de-DE", {
								style: "currency",
								currency: "EUR",
							}).format(loaderData.totalSpentCents / 100)}
						</div>
						<div className="stat-desc">
							{loaderData.receiptCount} receipt
							{loaderData.receiptCount === 1 ? "" : "s"} processed
						</div>
					</div>
				</div>

				<Link to="/upload" className="btn btn-primary">
					Upload receipts
				</Link>
			</main>
		</div>
	);
}
