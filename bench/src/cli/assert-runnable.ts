/**
 * Shared between `cli/run.ts` and `cli/run-unlabelled.ts`: a config is only
 * runnable if its key is set and its version is pinned. Checked before the
 * first paid call — a run against an unlabelled corpus can be large, and
 * failing on receipt 1 of N is much cheaper than failing on receipt N.
 */

import { unpinnedReason } from "../adapters/floating-alias";
import type { ExtractionAdapter } from "../adapters/types";

export function assertRunnable(
	adapter: ExtractionAdapter,
	model: string,
	allowFloating: boolean,
): void {
	const missingEnv = adapter.requiredEnv.filter((key) => !process.env[key]);
	if (missingEnv.length > 0) {
		throw new Error(
			`adapter "${adapter.id}" requires ${missingEnv.join(", ")}, not set in this environment`,
		);
	}

	const unpinned = unpinnedReason(adapter, model);
	if (unpinned && !allowFloating) {
		throw new Error(
			`${unpinned} — pass --allow-floating to run it anyway, or pin a version for a reproducible result`,
		);
	}
}
