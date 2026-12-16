ALTER TABLE `ingestion_cursors` ADD `last_polled_at` text;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `last_poll_status` text;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `last_poll_error_code` text;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `latest_ledger` integer;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `oldest_ledger` integer;