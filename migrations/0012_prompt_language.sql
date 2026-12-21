DROP INDEX `prompt_spent_day_unique`;--> statement-breakpoint
DROP INDEX `prompt_status_idx`;--> statement-breakpoint
ALTER TABLE `prompt` ADD `language` text DEFAULT 'pt-BR' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `prompt_language_spent_day_unique` ON `prompt` (`language`,`spent_day`);--> statement-breakpoint
CREATE INDEX `prompt_status_idx` ON `prompt` (`language`,`status`,`source`,`id`);--> statement-breakpoint
DROP INDEX `generation_round_day_idx`;--> statement-breakpoint
ALTER TABLE `generation_round` ADD `language` text DEFAULT 'pt-BR' NOT NULL;--> statement-breakpoint
CREATE INDEX `generation_round_day_idx` ON `generation_round` (`language`,`day`);