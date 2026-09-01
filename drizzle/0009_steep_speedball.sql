CREATE TABLE `last_upload_batch` (
	`user_id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`ok` text NOT NULL,
	`failed` text NOT NULL,
	`dismissed_at` integer,
	`version` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
