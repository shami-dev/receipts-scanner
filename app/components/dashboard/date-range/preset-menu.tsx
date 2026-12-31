import { Link } from "react-router";
import { CaretRightIcon, CheckIcon } from "~/components/icons";
import { RANGE_PRESETS } from "./presets";

/**
 * The first view of the date-range popover: the preset list, then a divider and
 * a "Custom range…" item that switches the popover to the calendar. The active
 * row (matched against the current `?range=` value) is tinted and checked.
 */
interface PresetMenuProps {
	activeId: string;
	presetHref: (id: string) => string;
	onNavigate: () => void;
	onCustom: () => void;
}

export function PresetMenu({
	activeId,
	presetHref,
	onNavigate,
	onCustom,
}: PresetMenuProps) {
	return (
		<div className="flex flex-col p-2">
			{RANGE_PRESETS.map((preset, i) => {
				const active = activeId === preset.id;
				return (
					<Link
						key={preset.id}
						to={presetHref(preset.id)}
						replace
						data-autofocus={i === 0 || undefined}
						aria-current={active ? "true" : undefined}
						className={`focus-ring-inset flex cursor-pointer items-center justify-between rounded-field px-3 py-2 text-left font-semibold text-sm ${
							active ? "text-primary-ink" : "text-base-content hover:bg-wash"
						}`}
						onClick={onNavigate}
					>
						{preset.label}
						{active && <CheckIcon aria-hidden className="h-3 w-3" />}
					</Link>
				);
			})}

			<hr className="my-1 border-hairline-soft" />

			<button
				type="button"
				aria-current={activeId === "custom" ? "true" : undefined}
				className={`focus-ring-inset flex cursor-pointer items-center justify-between rounded-field px-3 py-2 text-left font-semibold text-sm ${
					activeId === "custom"
						? "text-primary-ink"
						: "text-base-content hover:bg-wash"
				}`}
				onClick={onCustom}
			>
				Custom range…
				<CaretRightIcon aria-hidden className="h-3 w-3 opacity-60" />
			</button>
		</div>
	);
}
