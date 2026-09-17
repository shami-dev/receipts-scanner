CREATE TABLE `inbound_addresses` (
	`user_id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_addresses_token_unique` ON `inbound_addresses` (`token`);--> statement-breakpoint
CREATE TABLE `inbound_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider_email_id` text NOT NULL,
	`from` text NOT NULL,
	`subject` text,
	`received_at` integer DEFAULT (unixepoch()) NOT NULL,
	`status` text DEFAULT 'processing' NOT NULL,
	`results` text,
	`dismissed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_emails_provider_email_id_unique` ON `inbound_emails` (`provider_email_id`);--> statement-breakpoint
CREATE INDEX `inbound_emails_user_id_idx` ON `inbound_emails` (`user_id`);--> statement-breakpoint
ALTER TABLE `pending_receipts` ADD `source` text DEFAULT 'upload' NOT NULL;--> statement-breakpoint
ALTER TABLE `pending_receipts` ADD `source_from` text;--> statement-breakpoint
ALTER TABLE `pending_receipts` ADD `source_subject` text;