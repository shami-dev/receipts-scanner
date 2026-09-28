CREATE TABLE `receipt_extractions` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`extraction_model` text NOT NULL,
	`extraction_reasoning_effort` text NOT NULL,
	`extraction_prompt_hash` text NOT NULL,
	`classification_model` text NOT NULL,
	`classification_prompt_hash` text NOT NULL,
	`extraction_output` text NOT NULL,
	`classification_output` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `receipt_extractions_receipt_id_idx` ON `receipt_extractions` (`receipt_id`);--> statement-breakpoint
ALTER TABLE `pending_receipts` ADD `extraction_record` text;