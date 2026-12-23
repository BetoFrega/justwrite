CREATE TABLE `deleted_account` (
	`account_key` text PRIMARY KEY NOT NULL,
	`bonus_month` text,
	`free_roasts` integer NOT NULL,
	`deleted_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `text` ADD `appeal` text;--> statement-breakpoint
ALTER TABLE `text` ADD `erased_at` integer;