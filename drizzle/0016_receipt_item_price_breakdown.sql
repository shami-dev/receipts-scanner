ALTER TABLE `receipt_items` ADD `gross_price_cents` integer;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `discount_cents` integer;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `tax_class` text;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `tax_rate_percent` real;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `original_unit_price_cents` integer;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `loyalty_discount_cents` integer;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `discount_percent` real;