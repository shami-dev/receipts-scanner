import { count, eq, inArray, or } from "drizzle-orm";
import { deleteUserFiles, listUserFiles } from "~/lib/cloudinary.server";
import { isDemoUser } from "~/lib/demo.server";
import { describeError } from "~/lib/describe-error";
import { db, schema } from "../../db";

const {
	account,
	dailyUsage,
	inboundAddresses,
	inboundEmails,
	lastUploadBatch,
	pendingReceipts,
	productAliases,
	products,
	productTypes,
	receiptExtractions,
	receiptItems,
	receipts,
	session,
	user,
	verification,
} = schema;

/**
 * Deleting an account and everything tied to it. Both ways in end here: the
 * Delete account button (`routes/account.delete.ts`) and the owner's script
 * (`scripts/delete-account.ts`).
 *
 * Not reached from here: the email provider's own copy of forwarded emails,
 * which has no delete call and expires on its own after 30 days, and hashed
 * sign-in attempt counts (`auth_rate_limit`), which name nobody and are swept
 * within minutes of use.
 */

/**
 * Some older receipts recorded a photo's id with its extension, which storage
 * never had (see `deleteReceiptFile`).
 */
function withoutPhotoExtension(publicId: string): string {
	return publicId.replace(/\.(?:jpe?g|png|heic)$/, "");
}

/** What is held for one user id, for the script to show before it deletes. */
export async function summarizeAccount(userId: string) {
	const [owner, saved, waiting, [emails], storedFiles] = await Promise.all([
		db.query.user.findFirst({
			columns: { email: true },
			where: eq(user.id, userId),
		}),
		db
			.select({ publicId: receipts.sourcePublicId })
			.from(receipts)
			.where(eq(receipts.userId, userId)),
		db
			.select({ publicId: pendingReceipts.cloudinaryPublicId })
			.from(pendingReceipts)
			.where(eq(pendingReceipts.userId, userId)),
		db
			.select({ n: count() })
			.from(inboundEmails)
			.where(eq(inboundEmails.userId, userId)),
		listUserFiles(userId),
	]);

	const recorded = [...saved, ...waiting].flatMap(({ publicId }) =>
		publicId ? [withoutPhotoExtension(publicId)] : [],
	);
	const stored = new Set(storedFiles);
	return {
		email: owner?.email ?? null,
		receipts: saved.length,
		toReview: waiting.length,
		emails: emails.n,
		storedFiles: storedFiles.length,
		/**
		 * There are receipts, but this storage holds none of the files they were
		 * read from. Either it is the wrong storage account, where deleting would
		 * drop the rows and miss the files, or the files are already gone. A
		 * receipt from before file ids were recorded counts against an empty
		 * storage too.
		 */
		filesMissing:
			recorded.length > 0
				? !recorded.some((publicId) => stored.has(publicId))
				: saved.length > 0 && storedFiles.length === 0,
	};
}

/**
 * Deletes one account: its stored files, then its rows, the products it added
 * included. Shared rows (listed products, printed names, stores) stay.
 *
 * Files first, because they are the part that can fail halfway. The account is
 * still there afterwards, so its owner can simply try again; the other way
 * round, the files would be left with nobody able to ask for them.
 *
 * Safe to run for an id whose rows are already gone: it then clears whatever
 * files are left. `filesLeft` is true when the last look at storage failed.
 */
export async function deleteAccount(
	userId: string,
): Promise<{ filesLeft: boolean }> {
	if (isDemoUser({ id: userId })) {
		throw new Error("The demo account can't be deleted");
	}

	await deleteUserFiles(userId);
	await deleteAccountRows(userId);

	// Again, for a file that arrived during the first pass. The account is gone
	// by now, so a failure here can't be the user's to retry. A scan still
	// running deletes its own file when it finds the account gone. What nothing
	// catches is an upload another tab finishes after this.
	try {
		await deleteUserFiles(userId);
		return { filesLeft: false };
	} catch (error) {
		console.error(
			`Deleted account ${userId}, but couldn't check for late files. Run account:delete for this id again.`,
			describeError(error),
		);
		return { filesLeft: true };
	}
}

/**
 * Every row tied to the user, all or nothing.
 *
 * The tables that cascade from `user` are listed too: a cascade only runs when
 * the database enforces foreign keys, and a missed one would leave personal
 * data behind without an error.
 */
async function deleteAccountRows(userId: string): Promise<void> {
	const ownReceipts = db
		.select({ id: receipts.id })
		.from(receipts)
		.where(eq(receipts.userId, userId));
	const addedTypes = db
		.select({ id: productTypes.id })
		.from(productTypes)
		.where(eq(productTypes.userId, userId));
	const addedProducts = db
		.select({ id: products.id })
		.from(products)
		.where(inArray(products.productTypeId, addedTypes));

	await db.batch([
		db.delete(receiptItems).where(inArray(receiptItems.receiptId, ownReceipts)),
		db.delete(receiptExtractions).where(eq(receiptExtractions.userId, userId)),
		db.delete(receipts).where(eq(receipts.userId, userId)),
		db
			.delete(productAliases)
			.where(
				or(
					eq(productAliases.userId, userId),
					inArray(productAliases.productId, addedProducts),
				),
			),
		// The products the account added to the list, and the printed names filed
		// under them. The other names it bought stay, as every account shares
		// those.
		db
			.delete(products)
			.where(inArray(products.productTypeId, addedTypes)),
		db.delete(productTypes).where(eq(productTypes.userId, userId)),
		db.delete(pendingReceipts).where(eq(pendingReceipts.userId, userId)),
		db.delete(lastUploadBatch).where(eq(lastUploadBatch.userId, userId)),
		db.delete(inboundEmails).where(eq(inboundEmails.userId, userId)),
		db.delete(inboundAddresses).where(eq(inboundAddresses.userId, userId)),
		db.delete(dailyUsage).where(eq(dailyUsage.userId, userId)),
		db.delete(session).where(eq(session.userId, userId)),
		db.delete(account).where(eq(account.userId, userId)),
		// An unused password reset link: Better Auth keeps the user id as its
		// value, with no foreign key.
		db
			.delete(verification)
			.where(eq(verification.value, userId)),
		db.delete(user).where(eq(user.id, userId)),
	]);
}
