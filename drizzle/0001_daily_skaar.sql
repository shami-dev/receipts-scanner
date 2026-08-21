/*
 Adds `account.issuer`, required by Better Auth >= 1.7.

 SQLite cannot add a NOT NULL column without a default to a populated table, and
 leaving a default behind would let a future insert write an empty issuer. So the
 table is rebuilt instead, backfilling existing rows with the synthetic issuer
 Better Auth generates for providers that have none of their own:
 `local:{providerId}` — `local:credential` for every email/password account.

 No `PRAGMA foreign_keys` guard: nothing references `account`, and libSQL runs
 migrations inside a transaction, where that pragma is invalid — it stalls
 `drizzle-kit migrate` against Turso instead of failing loudly.
*/
CREATE TABLE `__new_account` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`issuer` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`id_token` text,
	`password` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_account` (
	`id`, `user_id`, `account_id`, `provider_id`, `issuer`, `access_token`,
	`refresh_token`, `access_token_expires_at`, `refresh_token_expires_at`,
	`scope`, `id_token`, `password`, `created_at`, `updated_at`
)
SELECT
	`id`, `user_id`, `account_id`, `provider_id`, 'local:' || `provider_id`,
	`access_token`, `refresh_token`, `access_token_expires_at`,
	`refresh_token_expires_at`, `scope`, `id_token`, `password`, `created_at`,
	`updated_at`
FROM `account`;--> statement-breakpoint
DROP TABLE `account`;--> statement-breakpoint
ALTER TABLE `__new_account` RENAME TO `account`;--> statement-breakpoint
CREATE UNIQUE INDEX `account_issuer_account_id_idx` ON `account` (`issuer`,`account_id`);
