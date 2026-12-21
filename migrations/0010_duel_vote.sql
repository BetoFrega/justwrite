CREATE TABLE `duel_vote` (
	`duel_id` integer PRIMARY KEY NOT NULL,
	`chosen_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`duel_id`) REFERENCES `roast`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chosen_id`) REFERENCES `roast`(`id`) ON UPDATE no action ON DELETE cascade
);
