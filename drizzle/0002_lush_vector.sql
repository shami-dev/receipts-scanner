CREATE TABLE `pending_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`cloudinary_public_id` text NOT NULL,
	`filename` text NOT NULL,
	`extracted` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pending_receipts_user_public_id_idx` ON `pending_receipts` (`user_id`,`cloudinary_public_id`);