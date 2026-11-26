ALTER TABLE `payees` ADD `due_month` integer;--> statement-breakpoint
ALTER TABLE `payees` ADD `yearly_plan` text DEFAULT 'save' NOT NULL;