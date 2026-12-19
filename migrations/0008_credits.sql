CREATE TABLE `credit_entry` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`delta` integer NOT NULL,
	`reason` text NOT NULL,
	`github_account_id` text,
	`bonus_month` text,
	`roast_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`roast_id`) REFERENCES `roast`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "credit_entry_shape" CHECK(("credit_entry"."reason" = 'bonus' AND "credit_entry"."delta" > 0 AND "credit_entry"."github_account_id" IS NOT NULL
            AND "credit_entry"."bonus_month" IS NOT NULL AND "credit_entry"."roast_id" IS NULL)
        OR ("credit_entry"."reason" IN ('roast', 'refund') AND "credit_entry"."delta" = (CASE "credit_entry"."reason" WHEN 'roast' THEN -1 ELSE 1 END)
            AND "credit_entry"."roast_id" IS NOT NULL AND "credit_entry"."github_account_id" IS NULL AND "credit_entry"."bonus_month" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_entry_github_account_id_unique` ON `credit_entry` (`github_account_id`);--> statement-breakpoint
CREATE INDEX `credit_entry_user_idx` ON `credit_entry` (`user_id`);--> statement-breakpoint
CREATE INDEX `credit_entry_bonus_month_idx` ON `credit_entry` (`bonus_month`);--> statement-breakpoint
CREATE UNIQUE INDEX `credit_entry_roast_reason_unique` ON `credit_entry` (`roast_id`,`reason`);