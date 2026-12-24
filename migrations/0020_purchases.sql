CREATE TABLE `purchase` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text,
	`payment_intent` text NOT NULL,
	`credits` integer NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`status` text NOT NULL,
	`paid_at` integer NOT NULL,
	`refund_amount` integer,
	`refund_requested_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_payment_intent_unique` ON `purchase` (`payment_intent`);--> statement-breakpoint
CREATE INDEX `purchase_user_idx` ON `purchase` (`user_id`);--> statement-breakpoint
CREATE TABLE `__new_credit_entry` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`delta` integer NOT NULL,
	`reason` text NOT NULL,
	`github_account_id` text,
	`bonus_month` text,
	`roast_id` integer,
	`purchase_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`roast_id`) REFERENCES `roast`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchase`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "credit_entry_shape" CHECK(("__new_credit_entry"."reason" = 'bonus' AND "__new_credit_entry"."delta" > 0 AND "__new_credit_entry"."github_account_id" IS NOT NULL
            AND "__new_credit_entry"."bonus_month" IS NOT NULL AND "__new_credit_entry"."roast_id" IS NULL AND "__new_credit_entry"."purchase_id" IS NULL)
        OR ("__new_credit_entry"."reason" IN ('roast', 'refund') AND "__new_credit_entry"."delta" = (CASE "__new_credit_entry"."reason" WHEN 'roast' THEN -1 ELSE 1 END)
            AND "__new_credit_entry"."roast_id" IS NOT NULL AND "__new_credit_entry"."github_account_id" IS NULL AND "__new_credit_entry"."bonus_month" IS NULL AND "__new_credit_entry"."purchase_id" IS NULL)
        OR (("__new_credit_entry"."reason" = 'purchase' AND "__new_credit_entry"."delta" > 0 OR "__new_credit_entry"."reason" = 'reversal' AND "__new_credit_entry"."delta" < 0)
            AND "__new_credit_entry"."purchase_id" IS NOT NULL AND "__new_credit_entry"."github_account_id" IS NULL AND "__new_credit_entry"."bonus_month" IS NULL AND "__new_credit_entry"."roast_id" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_credit_entry`("id", "user_id", "delta", "reason", "github_account_id", "bonus_month", "roast_id", "purchase_id", "created_at") SELECT "id", "user_id", "delta", "reason", "github_account_id", "bonus_month", "roast_id", NULL, "created_at" FROM `credit_entry`;--> statement-breakpoint
DROP TABLE `credit_entry`;--> statement-breakpoint
ALTER TABLE `__new_credit_entry` RENAME TO `credit_entry`;--> statement-breakpoint
CREATE UNIQUE INDEX `credit_entry_github_account_id_unique` ON `credit_entry` (`github_account_id`);--> statement-breakpoint
CREATE INDEX `credit_entry_user_idx` ON `credit_entry` (`user_id`);--> statement-breakpoint
CREATE INDEX `credit_entry_bonus_month_idx` ON `credit_entry` (`bonus_month`);--> statement-breakpoint
CREATE UNIQUE INDEX `credit_entry_roast_reason_unique` ON `credit_entry` (`roast_id`,`reason`);--> statement-breakpoint
CREATE UNIQUE INDEX `credit_entry_purchase_reason_unique` ON `credit_entry` (`purchase_id`,`reason`);