CREATE TABLE `roast` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`text_version_id` integer NOT NULL,
	`model` text NOT NULL,
	`tier` text NOT NULL,
	`status` text NOT NULL,
	`result` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`text_version_id`) REFERENCES `text_version`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "roast_result" CHECK(("roast"."status" = 'done') = ("roast"."result" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `roast_text_version_idx` ON `roast` (`text_version_id`);