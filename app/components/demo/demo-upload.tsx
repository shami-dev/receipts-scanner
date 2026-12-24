import { Link } from "react-router";
import { Panel } from "~/components/ui/panel";
import { describeCount } from "~/lib/format";

/** `/upload` in the demo: why there is nothing to upload to, instead of the dropzone. */
export function DemoUpload({ dailyScans }: { dailyScans: number }) {
	return (
		<main className="container mx-auto flex flex-col gap-6">
			<h1 className="text-2xl font-bold">Upload receipts</h1>
			<Panel className="px-5 py-12 text-center">
				<h2 className="font-medium text-base">Scanning needs an account</h2>
				<p className="mx-auto mt-1 max-w-prose text-balance text-base-content/70 text-sm">
					The demo only shows sample receipts. Create an account to scan your
					own. It&apos;s free, with up to {describeCount(dailyScans, "scan")} a
					day.
				</p>
				<Link to="/register" className="btn btn-primary btn-sm mt-4">
					Create account
				</Link>
			</Panel>
		</main>
	);
}
