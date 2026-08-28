CREATE TABLE `product_aliases` (
	`id` text PRIMARY KEY NOT NULL,
	`normalized_name` text NOT NULL,
	`store_id` text,
	`product_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_aliases_name_store_idx` ON `product_aliases` (`normalized_name`,`store_id`) WHERE store_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `product_aliases_name_global_idx` ON `product_aliases` (`normalized_name`) WHERE store_id is null;--> statement-breakpoint
CREATE INDEX `products_raw_name_product_type_id_idx` ON `products` (`raw_name`,`product_type_id`);--> statement-breakpoint
CREATE INDEX `receipt_items_receipt_id_idx` ON `receipt_items` (`receipt_id`);--> statement-breakpoint
CREATE INDEX `receipt_items_product_id_idx` ON `receipt_items` (`product_id`);--> statement-breakpoint
CREATE INDEX `receipts_user_id_transaction_date_idx` ON `receipts` (`user_id`,`transaction_date`);