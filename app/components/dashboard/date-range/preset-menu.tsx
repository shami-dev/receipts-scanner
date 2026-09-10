import { CaretRightIcon } from "~/components/icons";
import { RANGE_PRESETS } from "./presets";

/**
 * The first view of the date-range popover: the preset list, then a divider and
 * a "Custom range…" item that switches the popover to the calendar. The active
 * row (matched against the current `?range=` value) is tinted and checked.
 */
interface PresetMenuProps {
	activeId: string;
	onSelect: (id: string) => void;
	onCustom: () => void;
}

export function PresetMenu({ activeId, onSelect, onCustom }: PresetMenuProps) {
	return (
		<div className="flex flex-col p-1.5">
			{RANGE_PRESETS.map((preset, i) => {
				const active = activeId === preset.id;
				return (
					<button
						key={preset.id}
						type="button"
						data-autofocus={i === 0 || undefined}
						aria-current={active ? "true" : undefined}
						className={`flex items-center justify-between rounded-field px-3 py-2 text-left text-sm ${
							active
								? "font-medium text-primary"
								: "text-base-content hover:bg-base-200"
						}`}
						onClick={() => onSelect(preset.id)}
					>
						{preset.label}
						{active && <span aria-hidden="true">✓</span>}
					</button>
				);
			})}

			<hr className="my-1 border-base-300" />

			<button
				type="button"
				aria-current={activeId === "custom" ? "true" : undefined}
				className={`flex items-center justify-between rounded-field px-3 py-2 text-left text-sm ${
					activeId === "custom"
						? "font-medium text-primary"
						: "text-base-content hover:bg-base-200"
				}`}
				onClick={onCustom}
			>
				Custom range…
				<CaretRightIcon aria-hidden className="h-3.5 w-3.5 opacity-60" />
			</button>
		</div>
	);
}
