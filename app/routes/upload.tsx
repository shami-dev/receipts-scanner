import {
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	Link,
	type ShouldRevalidateFunctionArgs,
	useRevalidator,
} from "react-router";
import { useOpenSheet } from "~/components/dashboard/sheet-link";
import {
	CameraLine,
	CheckLine,
	PicturesLine,
	PlusLine,
} from "~/components/line-icons";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useShellActions } from "~/components/shell/shell-actions";
import { Feeder } from "~/components/upload/feeder";
import { PhotoSheet } from "~/components/upload/photo-sheet";
import {
	PickButtons,
	StartNotice,
	UploadStart,
} from "~/components/upload/start";
import { useIsDemo } from "~/hooks/use-is-demo";
import { onlyHashChanges } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { describeCount } from "~/lib/format";
import { countPendingReceipts } from "~/lib/pending-receipt.server";
import {
	countPickedFiles,
	onPickedFiles,
	takePickedFiles,
} from "~/lib/picked-files";
import { peekDailyQuota, quotaResetLabel } from "~/lib/rate-limit.server";
import { readScanLog } from "~/lib/scan-log.server";
import { samplesToUpload } from "~/lib/trying.server";
import { type Photo, uploadQueue } from "~/lib/upload-queue";
import { mainAction, statusLine, tally } from "~/lib/upload-words";

import type { Route } from "./+types/upload";

/** With this many left, a pick can be more than they are good for. */
const FEW_SCANS = 10;

export function meta() {
	return [{ title: "Upload · Receipts Scanner" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const [quota, log, waiting] = await Promise.all([
		peekDailyQuota(user.id, "receipt_upload", { request }),
		isDemoUser(user) ? null : readScanLog(user.id),
		countPendingReceipts(user.id),
	]);
	return {
		// Whose picked files this browser is keeping (`saved-upload-files`).
		userId: user.id,
		scansLeft: quota.remaining,
		dailyScans: quota.limit,
		resetLabel: quotaResetLabel(quota.resetAt),
		failures: log?.failed ?? [],
		waiting,
		samples: samplesToUpload(user),
	};
}

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	return !onlyHashChanges(args) && args.defaultShouldRevalidate;
}

export default function Upload({ loaderData }: Route.ComponentProps) {
	return (
		<main className="upload-page -mx-3 -my-4 sm:-mx-4">
			{useIsDemo() ? (
				<DemoUpload {...loaderData} />
			) : (
				<YourUploads {...loaderData} />
			)}
		</main>
	);
}

type Loaded = Route.ComponentProps["loaderData"];

/** Why there is nothing to upload to in the demo. */
function DemoUpload({ dailyScans, waiting }: Loaded) {
	return (
		<UploadStart waiting={waiting}>
			<StartNotice title="Scanning needs an account">
				<p>
					The demo only shows sample receipts. Create an account to scan your
					own. It&apos;s free, with up to {describeCount(dailyScans, "scan")} a
					day.
				</p>
				<Link
					to="/register"
					className="btn btn-primary mt-4 h-12 w-full rounded-key font-semibold text-base"
				>
					Create account
				</Link>
			</StartNotice>
		</UploadStart>
	);
}

const NONE: readonly Photo[] = [];

/** The photos, kept up to date by the queue, which outlives this page. */
function usePhotos({ userId, scansLeft, failures }: Loaded): readonly Photo[] {
	const photos = useSyncExternalStore(
		uploadQueue.subscribe,
		uploadQueue.snapshot,
		() => NONE,
	);

	// Before the first paint, or the empty page would show for a moment.
	const failuresRef = useRef(failures);
	useLayoutEffect(() => {
		void uploadQueue.open(userId, failuresRef.current);
	}, [userId]);
	useLayoutEffect(() => {
		uploadQueue.allow(scansLeft);
	}, [scansLeft]);

	// Files picked in the menu, here or on the page before this one.
	const pickedCount = useSyncExternalStore(
		onPickedFiles,
		countPickedFiles,
		() => 0,
	);
	useLayoutEffect(() => {
		if (pickedCount > 0) uploadQueue.add(takePickedFiles());
	}, [pickedCount]);

	useEffect(() => {
		const sendAgain = () => {
			if (navigator.onLine && document.visibilityState === "visible") {
				uploadQueue.sendLost({ onlyOffline: true });
			}
		};
		window.addEventListener("online", sendAgain);
		document.addEventListener("visibilitychange", sendAgain);
		return () => {
			window.removeEventListener("online", sendAgain);
			document.removeEventListener("visibilitychange", sendAgain);
		};
	}, []);

	// One more is over: the menu's count and the scans that are left changed.
	const { revalidate } = useRevalidator();
	const over = photos.filter(({ stage }) =>
		["ready", "failed", "late"].includes(stage.kind),
	).length;
	const overBefore = useRef(over);
	useEffect(() => {
		if (over > overBefore.current) void revalidate();
		overBefore.current = over;
	}, [over, revalidate]);

	return photos;
}

function YourUploads(loaded: Loaded) {
	const { scansLeft, dailyScans, resetLabel, waiting, samples } = loaded;
	const photos = usePhotos(loaded);
	const { sheet, close } = useOpenSheet();
	const open = photos.find(({ id }) => id === sheet);
	const canScan = scansLeft > 0;

	if (photos.length > 0) {
		return (
			<>
				<Machine photos={photos} resetLabel={resetLabel} />
				{open && <PhotoSheet photo={open} canScan={canScan} onClose={close} />}
			</>
		);
	}
	return (
		<UploadStart
			waiting={waiting}
			note={
				canScan && scansLeft <= FEW_SCANS
					? `${describeCount(scansLeft, "scan")} left today`
					: undefined
			}
		>
			<noscript>
				<p className="mb-4 rounded-key bg-(--look) p-3 font-medium text-ink">
					Uploading a receipt needs JavaScript.
				</p>
			</noscript>
			{canScan ? (
				<>
					<PickButtons />
					{samples.length > 0 && <SamplesButton samples={samples} />}
				</>
			) : (
				<StartNotice title="No scans left today">
					<p>
						All {dailyScans} are used. You can scan again {resetLabel}.
					</p>
				</StartNotice>
			)}
		</UploadStart>
	);
}

/** For trying the page where nobody has receipts of their own. */
function SamplesButton({ samples }: { samples: string[] }) {
	const [isBusy, setIsBusy] = useState(false);
	const use = async () => {
		setIsBusy(true);
		try {
			const { samplePhotos } = await import("~/lib/sample-photos.client");
			uploadQueue.add(await samplePhotos(samples));
		} finally {
			setIsBusy(false);
		}
	};
	return (
		<button
			type="button"
			disabled={isBusy}
			onClick={() => void use()}
			className="cursor-pointer btn btn-ghost mt-2 h-12 rounded-key font-semibold text-base text-primary-ink max-wide:w-full wide:-ml-4"
		>
			Use {samples.length} made-up photos
		</button>
	);
}

function Machine({
	photos,
	resetLabel,
}: {
	photos: readonly Photo[];
	resetLabel: string;
}) {
	const { pick } = useShellActions();
	const listRef = useRef<HTMLUListElement>(null);
	const countBefore = useRef(0);
	useLayoutEffect(() => {
		if (countBefore.current === 0) {
			// The page before it can be scrolled down to its last button.
			window.scrollTo(0, 0);
		} else if (photos.length > countBefore.current) {
			// One more, which can be far below the button that added it.
			listRef.current?.lastElementChild?.scrollIntoView({ block: "center" });
		}
		countBefore.current = photos.length;
	}, [photos.length]);
	const status = statusLine(photos, resetLabel);
	const count = photos.length;
	const isFed = photos.every(({ stage }) => stage.kind === "ready");
	const columns: Record<string, number> = {};
	for (const most of [2, 3, 4, 5])
		columns[`--c${most}`] = Math.min(most, count);

	return (
		<div className="machine-page">
			<div className="machine-head">
				<h1 className="font-semibold text-2xl text-ink leading-9 tracking-tight max-[22.5rem]:text-xl">
					Upload receipts
				</h1>
				<p className="grow whitespace-nowrap font-medium max-wide:text-right">
					{tally(photos)}
				</p>
				<div className="flex gap-2 max-wide:hidden">
					<button
						type="button"
						onClick={() => pick?.("files")}
						className={`cursor-pointer ${BUTTON} border-rule bg-card text-ink shadow-none`}
					>
						<PlusLine className="size-5" />
						Add files
					</button>
					<MainButton photos={photos} />
				</div>
			</div>
			{status && (
				<p className="machine-status" data-look={status.isLook || undefined}>
					{status.isLook ? (
						<span aria-hidden className="bang">
							!
						</span>
					) : (
						<CheckLine className="size-5 shrink-0" />
					)}
					{status.text}
				</p>
			)}
			<output className="sr-only">
				{[tally(photos), status?.text].filter(Boolean).join(". ")}
			</output>
			<ul
				ref={listRef}
				className="machine"
				data-alone={count === 1 || undefined}
				data-fed={isFed || undefined}
				style={columns}
			>
				{photos.map((photo) => (
					<Feeder key={photo.key} photo={photo} />
				))}
			</ul>
			<div className="machine-bar wide:hidden">
				<button
					type="button"
					aria-label="Take another photo"
					onClick={() => pick?.("camera")}
					className={`cursor-pointer ${BUTTON} w-12 border-0 bg-page px-0 text-ink shadow-none`}
				>
					<CameraLine className="size-6" />
				</button>
				<button
					type="button"
					aria-label="Choose more photos"
					onClick={() => pick?.("photos")}
					className={`cursor-pointer ${BUTTON} w-12 border-0 bg-page px-0 text-ink shadow-none`}
				>
					<PicturesLine className="size-6" />
				</button>
				<MainButton photos={photos} />
			</div>
		</div>
	);
}

const BUTTON = "btn h-12 gap-2 rounded-key font-semibold text-base";
const MAIN = `${BUTTON} max-wide:grow wide:min-w-33 disabled:text-base-content`;

function MainButton({ photos }: { photos: readonly Photo[] }) {
	const action = mainAction(photos);
	if (action.kind === "open") {
		return (
			<Link to={action.to} prefetch="render" className={`${MAIN} btn-primary`}>
				{action.label}
			</Link>
		);
	}
	const run = {
		"send-held": uploadQueue.sendHeld,
		"send-lost": uploadQueue.sendLost,
		"send-failed": uploadQueue.sendFailed,
		clear: uploadQueue.clear,
		none: undefined,
	}[action.kind];
	return (
		<button
			type="button"
			disabled={!run}
			onClick={() => run?.()}
			className={`cursor-pointer ${MAIN} ${action.kind === "clear" ? "border-rule bg-card text-ink shadow-none" : "btn-primary"}`}
		>
			{action.label}
		</button>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load Upload"
			description="Receipts you've already scanned are safe in To review. Try again in a moment."
			to="/upload"
			label="Back to Upload"
		/>
	);
}
