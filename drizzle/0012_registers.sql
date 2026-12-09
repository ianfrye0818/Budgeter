CREATE TABLE `downloaded_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`merchant_name` text,
	`bank_category` text,
	`check_number` text,
	`raw` text,
	`entry_id` integer,
	`removed_at` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entry_id`) REFERENCES `register_entries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `downloaded_unique` ON `downloaded_transactions` (`source`,`account_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `downloaded_entry_idx` ON `downloaded_transactions` (`entry_id`);--> statement-breakpoint
CREATE TABLE `plaid_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` text NOT NULL,
	`access_token_enc` text NOT NULL,
	`institution_id` text,
	`institution_name` text,
	`cursor` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`last_error` text,
	`last_synced_at` text,
	`accounts_json` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plaid_items_item_id_unique` ON `plaid_items` (`item_id`);--> statement-breakpoint
CREATE TABLE `register_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`date` text NOT NULL,
	`payee_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`check_number` text,
	`memo` text,
	`review_status` text DEFAULT 'manual' NOT NULL,
	`cleared` text DEFAULT 'uncleared' NOT NULL,
	`transfer_entry_id` integer,
	`bank_removed` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transfer_entry_id`) REFERENCES `register_entries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `register_entries_account_date_idx` ON `register_entries` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX `register_entries_review_idx` ON `register_entries` (`review_status`);--> statement-breakpoint
CREATE TABLE `register_splits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entry_id` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`kind` text DEFAULT 'uncategorized' NOT NULL,
	`payee_id` integer,
	`income_source_id` integer,
	`transfer_account_id` integer,
	`memo` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `register_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payee_id`) REFERENCES `payees`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`income_source_id`) REFERENCES `income_sources`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`transfer_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `register_splits_entry_idx` ON `register_splits` (`entry_id`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `institution` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `mask` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `register_start_date` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `opening_balance_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `plaid_item_id` integer REFERENCES plaid_items(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `accounts` ADD `plaid_account_id` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `ofx_account_key` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `bank_balance_cents` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `bank_balance_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_plaid_account_id_unique` ON `accounts` (`plaid_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_ofx_account_key_unique` ON `accounts` (`ofx_account_key`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `split_id` integer REFERENCES register_splits(id) ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_split_id_unique` ON `transactions` (`split_id`);