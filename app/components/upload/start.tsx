import type { ReactNode } from "react";
import { Link } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import {
	CameraLine,
	EnvelopeLine,
	GoLine,
	PicturesLine,
	TrayLine,
} from "~/components/line-icons";
import { useShellActions } from "~/components/shell/shell-actions";
import { DrawnSnap } from "~/components/upload/snap";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import { describeCount } from "~/lib/format";

const BUTTON = "btn h-13 gap-2 rounded-key font-semibold text-base";

/** The page before anything is picked: the machine, and what it does. */
export function UploadStart({
	note,
	waiting,
	children,
}: {
	/** Beside the heading. */
	note?: string;
	/** Receipts to review. */
	waiting: number;
	/** What there is to do. */
	children: ReactNode;
}) {
	const { forwardByEmail } = useShellActions();
	return (
		<div className="upload-start">
			<div className="start-head">
				<h1 className="font-semibold text-2xl text-ink leading-9 tracking-tight wide:text-4xl">
					Upload receipts
				</h1>
				{note && <p className="font-medium">{note}</p>}
			</div>
			<div aria-hidden className="start-feed">
				<DrawnSnap print="bakery" />
				<DrawnSnap print="pdf" />
				<DrawnSnap print="long" />
			</div>
			<i aria-hidden className="start-bar" />
			<div aria-hidden className="start-slip">
				<div className="ticket">
					{SAMPLE.map(({ picture, width }) => (
						<span key={picture} className="start-item">
							<FoodPicture name={picture} />
							<i style={{ width }} />
							<i />
						</span>
					))}
					<span className="start-code" />
				</div>
			</div>
			<div className="start-act">{children}</div>
			{(waiting > 0 || forwardByEmail) && (
				<div className="start-ways">
					{waiting > 0 && (
						<Link to="/to-review" prefetch="intent" className={WAY}>
							<TrayLine className="size-6" />
							<span className="grow">
								{describeCount(waiting, "receipt")} to review
							</span>
							<GoLine className="size-4 opacity-60" />
						</Link>
					)}
					{forwardByEmail && (
						<button
							type="button"
							onClick={forwardByEmail}
							className={`cursor-pointer ${WAY}`}
						>
							<EnvelopeLine className="size-6" />
							<span className="grow">Forward by email</span>
							<GoLine className="size-4 opacity-60" />
						</button>
					)}
				</div>
			)}
		</div>
	);
}

const WAY =
	"press-ink flex min-h-13 w-full items-center gap-3 rounded-key px-3 text-left font-medium text-ink";

const SAMPLE: { picture: FoodPictureName; width: string }[] = [
	{ picture: "tomato", width: "46%" },
	{ picture: "cheese", width: "34%" },
	{ picture: "croissant", width: "52%" },
	{ picture: "banana", width: "40%" },
];

/**
 * The ways to pick a file. A phone has PDFs apart, as an iPhone only opens its
 * files at once when no pictures are accepted.
 */
export function PickButtons() {
	const { pick } = useShellActions();
	if (!pick) return null;
	return (
		<>
			<p className="start-lead max-wide:hidden">
				Drop photos or PDFs on this page
			</p>
			<div className="grid gap-2 wide:hidden">
				<button
					type="button"
					className={`cursor-pointer ${BUTTON} btn-primary`}
					onClick={() => pick("camera")}
				>
					<CameraLine className="size-6" />
					Take a photo
				</button>
				<div className="grid grid-cols-2 gap-2">
					<button
						type="button"
						className={`cursor-pointer ${BUTTON} border-rule bg-card px-2 text-ink shadow-none`}
						onClick={() => pick("photos")}
					>
						Choose photos
					</button>
					<button
						type="button"
						className={`cursor-pointer ${BUTTON} border-rule bg-card px-2 text-ink shadow-none`}
						onClick={() => pick("pdfs")}
					>
						Choose PDFs
					</button>
				</div>
			</div>
			<button
				type="button"
				className={`cursor-pointer ${BUTTON} btn-primary px-6 max-wide:hidden`}
				onClick={() => pick("files")}
			>
				<PicturesLine className="size-6" />
				Choose files
			</button>
			<p className="mt-3 max-wide:text-center">
				<span className="max-wide:hidden">JPG, PNG, HEIC or PDF. </span>
				One receipt in each photo.
			</p>
		</>
	);
}

/** Instead of those, when there is nothing to pick for. */
export function StartNotice({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<div className="rounded-key bg-card p-4 text-pretty wide:max-w-90">
			<h2 className="font-semibold text-ink text-lg leading-6">{title}</h2>
			<div className="mt-1">{children}</div>
		</div>
	);
}
