import { useState } from "react";
import { useFetcher } from "react-router";
import { useOpenSheet } from "~/components/dashboard/sheet-link";
import { EmailSheet } from "~/components/to-review/email-sheet";
import { FailedTicket, ReadingTicket } from "~/components/to-review/tickets";
import { Toast } from "~/components/ui/toast";
import type { FailedEmailRow } from "~/lib/to-review-rows";
import type { action } from "~/routes/to-review";

type Intent = "retryEmail" | "dismissEmail";

const FAILED_TITLE: Record<Intent, string> = {
	retryEmail: "Couldn't read that email again",
	dismissEmail: "Couldn't dismiss that email",
};

/**
 * An email that couldn't be read, or not all of it: its ticket, the sheet with
 * why, and both things that can be done about it. Each one has its own fetcher,
 * so two dismissed one after the other both go.
 */
export function FailedEmail({
	email,
	canRetry,
	canDismiss,
}: {
	email: FailedEmailRow;
	canRetry: boolean;
	/** False in the demo, where nothing can be changed. */
	canDismiss: boolean;
}) {
	const { sheet, close } = useOpenSheet();
	const fetcher = useFetcher<typeof action>();
	/** The last thing asked for, until its failure is dismissed. */
	const [asked, setAsked] = useState<Intent | null>(null);
	const isBusy = fetcher.state !== "idle";
	const name = `mail-${email.id}`;

	const ask = (intent: Intent) => {
		setAsked(intent);
		fetcher.submit({ intent, emailId: email.id }, { method: "post" });
	};
	const askFromSheet = (intent: Intent) => () => {
		close();
		ask(intent);
	};

	if (isBusy && asked === "dismissEmail") return null;
	if (isBusy) return <ReadingTicket {...email} progress={null} />;
	return (
		<>
			<FailedTicket email={email} sheet={name} />
			{sheet === name && (
				<EmailSheet
					email={email}
					onRetry={
						canRetry && email.retryable ? askFromSheet("retryEmail") : undefined
					}
					onDismiss={canDismiss ? askFromSheet("dismissEmail") : undefined}
					onClose={close}
				/>
			)}
			{asked && fetcher.data && "failed" in fetcher.data && (
				<Toast
					tone="error"
					picture="torn"
					title={FAILED_TITLE[asked]}
					action={{ label: "Try again", onClick: () => ask(asked) }}
					onDismiss={() => setAsked(null)}
				/>
			)}
		</>
	);
}
