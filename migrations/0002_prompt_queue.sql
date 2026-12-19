CREATE TABLE `prompt` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`theme` text NOT NULL,
	`checks` text NOT NULL,
	`free_constraints` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`spent_day` text,
	`first_submission_at` integer,
	`closes_at` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT "prompt_state" CHECK(("prompt"."status" = 'queued' AND "prompt"."spent_day" IS NULL AND "prompt"."first_submission_at" IS NULL AND "prompt"."closes_at" IS NULL)
        OR ("prompt"."status" = 'spent' AND "prompt"."spent_day" IS NOT NULL AND "prompt"."first_submission_at" IS NOT NULL AND "prompt"."closes_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prompt_spent_day_unique` ON `prompt` (`spent_day`);--> statement-breakpoint
CREATE INDEX `prompt_status_idx` ON `prompt` (`status`,`source`,`id`);