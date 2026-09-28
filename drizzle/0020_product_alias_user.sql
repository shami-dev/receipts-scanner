DROP INDEX `product_aliases_name_global_idx`;--> statement-breakpoint
ALTER TABLE `product_aliases` ADD `user_id` text REFERENCES user(id);--> statement-breakpoint
CREATE UNIQUE INDEX `product_aliases_user_name_idx` ON `product_aliases` (`user_id`,`normalized_name`) WHERE user_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `product_aliases_name_global_idx` ON `product_aliases` (`normalized_name`) WHERE store_id is null and user_id is null;