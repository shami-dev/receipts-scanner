import { useEffect, useState } from "react";
import { XIcon } from "~/components/icons";
import { formatDate } from "~/lib/format";

interface ReviewSmallScreenNoteProps {
	/**
	 * How many line items are on this receipt — the concrete reason a narrow
	 * screen is awkward here (photo vs. a long list, side by side).
	 */
	itemCount: number;
	/** When this pending row — and the link that reopens it — expires. */
	expiresAt: Date;
	/**
	 * Visibility is the caller's call: the route passes `sm:hidden` so the note
	 * only shows on small screens, the dev gallery leaves it off so the state is
	 * always visible. Everything else about the note is the same.
	 */
	className?: string;
}

// Dismissal is a device-local preference: once a small-screen user has waved this
// away, they mean it — across batch advances (the form is keyed on `?token=`, so
// this component remounts for every receipt) and across visits. `localStorage`
// is the right store for it: origin-scoped, never sent to the server, nothing
// security-sensitive to protect (it is "the user closed a hint").
const DISMISSED_KEY = "review-small-screen-note-dismissed";

function readDismissed(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return window.localStorage.getItem(DISMISSED_KEY) === "1";
	} catch {
		return false;
	}
}

/**
 * An advisory, not a stop. The review form was deliberately built to work at
 * 375px (the items table was removed for exactly this reason, and that was
 * verified), so refusing to render it would throw away shipped work. This note
 * states the constraint, offers the link so the user can move to a laptop, and
 * gets out of the way — it is dismissible, and the form below stays fully usable
 * either way.
 */
export function ReviewSmallScreenNote({
	itemCount,
	expiresAt,
	className,
}: ReviewSmallScreenNoteProps) {
	// Starts `false` on both the server and the first client render so hydration
	// matches; the stored preference is applied once, after mount. A previously
	// dismissed note therefore flashes for a frame on a hard load before it
	// unmounts — the price of keeping this state fully client-side.
	const [dismissed, setDismissed] = useState(false);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (readDismissed()) setDismissed(true);
	}, []);

	if (dismissed) return null;

	function handleDismiss() {
		setDismissed(true);
		try {
			window.localStorage.setItem(DISMISSED_KEY, "1");
		} catch {
			// Storage unavailable (private mode, disabled) — the note simply
			// reappears next time, which is a tolerable degradation.
		}
	}

	async function handleCopy() {
		try {
			await navigator.clipboard.writeText(window.location.href);
			setCopied(true);
			// A quiet confirmation that fades on its own; if the component has
			// unmounted by then the state update is a harmless no-op.
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			// Clipboard access denied or unavailable (an insecure context). The
			// URL is in the address bar regardless, so there is nothing better to
			// fall back to.
		}
	}

	return (
		<section
			className={`flex flex-col gap-3 rounded-box border border-base-300 bg-base-200/50 px-4 py-3.5${
				className ? ` ${className}` : ""
			}`}
		>
			<div className="flex items-start gap-3">
				<div className="grow">
					<p className="text-sm font-medium">Easier on a bigger screen</p>
					<p className="mt-1 text-xs text-base-content/70">
						You can check this receipt here, but it means comparing the photo
						against {itemCount} {itemCount === 1 ? "line" : "lines"} on a narrow
						screen. This link works until{" "}
						{formatDate(expiresAt, "de-DE", {
							day: "numeric",
							month: "short",
							year: "numeric",
							// Pin the zone so the UTC server and the local browser render the
							// same day — see `formatDayTime` in `~/lib/format`.
							timeZone: "Europe/Berlin",
						})}{" "}
						if you'd rather finish on a laptop.
					</p>
				</div>
				<button
					type="button"
					className="btn btn-square btn-ghost btn-xs shrink-0"
					onClick={handleDismiss}
					aria-label="Dismiss"
				>
					<XIcon aria-hidden className="h-4 w-4" />
				</button>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					className="btn btn-outline btn-xs"
					onClick={handleCopy}
					aria-live="polite"
				>
					{copied ? "Link copied" : "Copy link"}
				</button>
				<span className="font-mono text-xs text-base-content/70">
					Your other reviews are safe in the meantime
				</span>
			</div>
		</section>
	);
}
