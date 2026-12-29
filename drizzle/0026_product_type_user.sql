ALTER TABLE `product_types` ADD `user_id` text REFERENCES user(id);--> statement-breakpoint
ALTER TABLE `product_types` ADD `name_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `product_types_user_name_idx` ON `product_types` (`user_id`,`name_key`) WHERE user_id is not null;