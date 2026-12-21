CREATE TABLE `roast_feedback` (
	`roast_id` integer PRIMARY KEY NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`roast_id`) REFERENCES `roast`(`id`) ON UPDATE no action ON DELETE cascade
);
