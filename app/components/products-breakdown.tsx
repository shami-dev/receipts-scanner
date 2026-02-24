import type React from "react";

interface ProductRow {
	id: string;
	name: string;
	purchaseCount: number;
	totalCents: number;
}

interface ProductsBreakdownProps {
	title: string;
	items: ProductRow[];
	emptyMessage?: string;
}

export const ProductsBreakdown: React.FC<ProductsBreakdownProps> = ({
	title,
	items,
	emptyMessage = "No product purchases in this period.",
}) => {
	if (items.length === 0) {
		return <p className="text-base-content/70">{emptyMessage}</p>;
	}

	const totalCents = items.reduce((sum, r) => sum + r.totalCents, 0);

	return (
		<div
			style={{
				background: "rgba(255,255,255,0.8)",
				backdropFilter: "blur(10px)",
				borderRadius: "1rem",
				border: "1.5px solid #d1d5db",
				padding: "1rem 1.25rem 1.25rem",
				maxWidth: "520px",
				boxShadow: "0 4px 6px rgba(0,0,0,0.1)",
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
			{items.map((row, index) => {
				const pastel = [
					"#BFDBFE",
					"#BBF7D0",
					"#FECACA",
					"#FEF08A",
					"#E9D5FF",
					"#BAE6FD",
					"#D1FAE5",
					"#FECDD3",
					"#FEF9C3",
				][index % 9];
				const pct =
					totalCents > 0 ? Math.round((row.totalCents / totalCents) * 100) : 0;
				const formattedAmount = new Intl.NumberFormat("de-DE", {
					style: "currency",
					currency: "EUR",
				}).format(row.totalCents / 100);
				return (
					<div key={row.id} style={{ marginBottom: "1rem" }}>
						{/* Name + Amount + Count */}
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
						<div
							style={{
								display: "flex",
								alignItems: "center",
								height: "2rem",
								borderRadius: "0.5rem",
								border: "1.5px solid #d1d5db",
								background: "white",
								overflow: "hidden",
								position: "relative",
							}}
						>
							{/* Fill */}
							<div
								style={{
									position: "absolute",
									top: "3px",
									bottom: "3px",
									left: "3px",
									width: `calc(${pct}% - 3px)`,
									background: pastel,
									borderRadius: "0.35rem",
									minWidth: pct > 0 ? "1.5rem" : "0",
									transition: "width 0.6s cubic-bezier(0.4,0,0.2,1)",
								}}
							/>
							{/* Percentage */}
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
						{/* Purchase count */}
						<p
							style={{
								fontSize: "0.85rem",
								color: "#4b5563",
								marginTop: "0.25rem",
							}}
						>
							Purchased {row.purchaseCount}{" "}
							{row.purchaseCount === 1 ? "time" : "times"}
						</p>
					</div>
				);
			})}
		</div>
	);
};
