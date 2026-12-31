import { useState } from "react";
import { Toast } from "~/components/ui/toast";
import {
	describeEmailArrivals,
	type EmailArrivals,
	postEmailSeen,
} from "~/lib/email-arrivals";

/**
 * Tells the user once that receipts sent by email have arrived — the reviews
 * they made, and emails that produced none. The count on To review
 * goes up too, but nobody watches it.
 *
 * Patient, unlike a flash toast: the arrival happened while the user was
 * elsewhere, so it waits until they close it or follow Review (which lands on
 * /to-review, where the layout marks everything seen once the page renders).
 * Closing posts the newest arrival's time to `resources/email-seen`, so a
 * receipt landing while this is up gets a notice of its own. Hidden at once;
 * shown again if the post fails, so closing can be retried.
 *
 * It lets any other toast go first (`ui/toast-queue.ts`).
 */
export function EmailArrivalNotice({ arrivals }: { arrivals: EmailArrivals }) {
	const [closedUpTo, setClosedUpTo] = useState<number | null>(null);
	if (closedUpTo !== null && arrivals.latestAt <= closedUpTo) return null;

	const close = async () => {
		const seenAt = arrivals.latestAt;
		setClosedUpTo(seenAt);
		if (!(await postEmailSeen(seenAt))) setClosedUpTo(null);
	};

	return (
		<Toast
			patient
			picture="emailed"
			{...describeEmailArrivals(arrivals)}
			action={{ label: "Review them", to: "/to-review" }}
			onDismiss={close}
		/>
	);
}
