/**
 * Carrying a change of the product list to what is already saved.
 *
 * A listed product has a row in `product_types` from the first time someone
 * saves it, with the name and the subcategory it had then. Saving it again
 * brings the row in line, and so does this, for the ones nobody buys any more.
 *
 * Not scoped by `userId`: these rows belong to nobody (`db/schema.ts`), and
 * nothing here reads who bought what.
 */

import { isNull } from "drizzle-orm";
import { homeIdOf } from "~/lib/product-filing";
import { listedProduct } from "~/lib/product-list";
import { fileListed, taxonomyInserts } from "~/lib/product-rows.server";
import { writeAtomically } from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const { productTypes } = schema;

/** Gives every saved listed product today's name and place. Returns how many changed. */
export async function syncProductList(): Promise<number> {
	const saved = await db
		.select({
			id: productTypes.id,
			name: productTypes.name,
			subcategoryId: productTypes.subcategoryId,
		})
		.from(productTypes)
		.where(isNull(productTypes.userId));
	const changed = saved.flatMap((row) => {
		const listed = listedProduct(row.id);
		return listed &&
			(listed.name !== row.name || homeIdOf(listed) !== row.subcategoryId)
			? [fileListed(listed)]
			: [];
	});
	if (changed.length > 0) await writeAtomically(taxonomyInserts(changed));
	return changed.length;
}
