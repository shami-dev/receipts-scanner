const PASTEL_COLORS = [
	"#BFDBFE", // blue
	"#BBF7D0", // green
	"#FECACA", // pink/red
	"#FEF08A", // yellow
	"#E9D5FF", // purple
	"#BAE6FD", // sky
	"#D1FAE5", // emerald
	"#FECDD3", // rose
	"#FEF9C3", // pale yellow
];

export interface SpendingRow {
	id: string;
	name: string;
	totalCents: number;
}

interface SpendingBreakdownProps {
	title: string;
	items: SpendingRow[];
	emptyMessage?: string;
}

export function SpendingBreakdown({
	title,
	items,
	emptyMessage = "No spending data in this period.",
}: SpendingBreakdownProps) {
	if (items.length === 0) {
		return <p className="text-base-content/70">{emptyMessage}</p>;
	}

	const sorted = [...items].sort((a, b) => b.totalCents - a.totalCents);
	const totalCents = sorted.reduce((sum, r) => sum + r.totalCents, 0);

	return (
		<div
			style={{
				background: "white",
				borderRadius: "1rem",
				border: "1.5px solid #d1d5db",
				padding: "1rem 1.25rem 1.25rem",
				maxWidth: "520px",
			}}
		>
			{/* Header */}
			<div
				style={{
					display: "flex",
					justifyContent: "space-between",
					marginBottom: "0.5rem",
				}}
			>
				<span
					style={{
						fontWeight: 700,
						fontSize: "1rem",
						color: "#111827",
					}}
				>
					{title}
				</span>
				<span
					style={{
						fontWeight: 700,
						fontSize: "1rem",
						color: "#111827",
					}}
				>
					Total Spending
				</span>
			</div>
			<hr
				style={{
					borderColor: "#e5e7eb",
					marginBottom: "0.75rem",
				}}
			/>

			{/* Rows */}
			{sorted.map((row, index) => {
				const color = PASTEL_COLORS[index % PASTEL_COLORS.length];
				const pct =
					totalCents > 0 ? Math.round((row.totalCents / totalCents) * 100) : 0;
				const formattedAmount = new Intl.NumberFormat("de-DE", {
					style: "currency",
					currency: "EUR",
				}).format(row.totalCents / 100);

				return (
					<div key={row.id} style={{ marginBottom: "1rem" }}>
						{/* Name + Amount */}
						<div
							style={{
								display: "flex",
								justifyContent: "space-between",
								marginBottom: "0.3rem",
							}}
						>
							<span style={{ fontWeight: 500, color: "#111827" }}>
								{row.name}
							</span>
							<span style={{ fontWeight: 500, color: "#111827" }}>
								{formattedAmount}
							</span>
						</div>

						{/* Progress bar */}
						<div
							style={{
								width: "100%",
								height: "2rem",
								borderRadius: "0.5rem",
								border: "1.5px solid #d1d5db",
								background: "white",
								display: "flex",
								alignItems: "center",
								overflow: "hidden",
								position: "relative",
							}}
						>
							{/* Colored fill */}
							<div
								style={{
									position: "absolute",
									top: "3px",
									bottom: "3px",
									left: "3px",
									width: `calc(${pct}% - 3px)`,
									background: color,
									borderRadius: "0.35rem",
									minWidth: pct > 0 ? "1.5rem" : "0",
									transition: "width 0.6s cubic-bezier(0.4,0,0.2,1)",
								}}
							/>
							{/* % label */}
							<span
								style={{
									position: "absolute",
									left: `calc(${pct}% + 0.35rem)`,
									fontSize: "0.8rem",
									color: "#6b7280",
									whiteSpace: "nowrap",
								}}
							>
								{pct}%
							</span>
						</div>
					</div>
				);
			})}
		</div>
	);
}
