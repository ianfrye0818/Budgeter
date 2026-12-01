ALTER TABLE `payees` ADD `interval_months` integer DEFAULT 12 NOT NULL;--> statement-breakpoint
-- Yearly bills became 'every 12 months'.
UPDATE `payees` SET `default_mode` = 'periodic' WHERE `default_mode` = 'yearly';
