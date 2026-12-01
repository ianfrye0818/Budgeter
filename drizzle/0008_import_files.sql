CREATE TABLE `import_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`file_name` text NOT NULL,
	`csv` text NOT NULL,
	`date_from` text NOT NULL,
	`date_to` text NOT NULL,
	`row_count` integer NOT NULL,
	`transaction_count` integer NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
