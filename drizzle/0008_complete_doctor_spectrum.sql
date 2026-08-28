ALTER TABLE `receipt_items` ADD `pantry_relevant` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `receipts` ADD `receipt_kind` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `pantry_relevant` integer DEFAULT true NOT NULL;