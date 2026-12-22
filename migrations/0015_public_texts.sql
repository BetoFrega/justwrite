CREATE TABLE `prompt_waiver` (
	`user_id` text NOT NULL,
	`prompt_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `prompt_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `prompt`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `text` ADD `published_at` integer;--> statement-breakpoint
CREATE INDEX `text_prompt_published_idx` ON `text` (`prompt_id`,`published_at`);