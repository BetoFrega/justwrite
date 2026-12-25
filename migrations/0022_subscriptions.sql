CREATE TABLE `subscription` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text,
	`stripe_id` text NOT NULL,
	`plan` text NOT NULL,
	`daily` integer NOT NULL,
	`status` text NOT NULL,
	`paid_from` integer NOT NULL,
	`paid_until` integer NOT NULL,
	`active_until` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_stripe_id_unique` ON `subscription` (`stripe_id`);--> statement-breakpoint
CREATE INDEX `subscription_user_idx` ON `subscription` (`user_id`);--> statement-breakpoint
ALTER TABLE `purchase` ADD `subscription_id` integer REFERENCES subscription(id);--> statement-breakpoint
CREATE INDEX `purchase_subscription_idx` ON `purchase` (`subscription_id`);