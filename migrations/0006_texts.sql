CREATE TABLE `text_version` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`text_id` integer NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`checks` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`text_id`) REFERENCES `text`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `text_version_number_unique` ON `text_version` (`text_id`,`number`);--> statement-breakpoint
CREATE TABLE `text` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`prompt_id` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`first_sent_at` integer,
	`locks_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `prompt`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "text_lock_state" CHECK(("text"."first_sent_at" IS NULL AND "text"."locks_at" IS NULL) OR ("text"."first_sent_at" IS NOT NULL AND "text"."locks_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `text_user_prompt_unique` ON `text` (`user_id`,`prompt_id`);