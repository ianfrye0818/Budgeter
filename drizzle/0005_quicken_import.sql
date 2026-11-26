CREATE TABLE `import_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`target` text NOT NULL,
	`target_id` integer,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_rules_unique` ON `import_rules` (`source`,`kind`,`key`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `source` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `external_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_external_unique` ON `transactions` (`source`,`external_id`);