CREATE TABLE `generation_round` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day` text NOT NULL,
	`started_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `generation_round_day_idx` ON `generation_round` (`day`);