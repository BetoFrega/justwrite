CREATE TABLE `prompt_waiver` (
	`user_id` text NOT NULL,
	`prompt_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `prompt_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `prompt`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `text_report` (
	`text_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`version` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`text_id`, `user_id`, `version`),
	FOREIGN KEY (`text_id`) REFERENCES `text`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `text_review` (
	`text_id` integer NOT NULL,
	`version` integer NOT NULL,
	`verdict` text,
	`category` text,
	`quote` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`text_id`, `version`),
	FOREIGN KEY (`text_id`) REFERENCES `text`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `text_review_created_idx` ON `text_review` (`created_at`);--> statement-breakpoint
ALTER TABLE `text` ADD `published_at` integer;--> statement-breakpoint
ALTER TABLE `text` ADD `published_as` text;--> statement-breakpoint
ALTER TABLE `text` ADD `moderation` text;--> statement-breakpoint
ALTER TABLE `text` ADD `kept_version` integer;--> statement-breakpoint
CREATE INDEX `text_prompt_published_idx` ON `text` (`prompt_id`,`published_at`);