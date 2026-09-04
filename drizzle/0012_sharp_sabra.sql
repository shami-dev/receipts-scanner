ALTER TABLE `last_upload_batch` DROP COLUMN `skipped`;--> statement-breakpoint
ALTER TABLE `pending_receipts` DROP COLUMN `perceptual_hash`;--> statement-breakpoint
ALTER TABLE `receipts` DROP COLUMN `perceptual_hash`;