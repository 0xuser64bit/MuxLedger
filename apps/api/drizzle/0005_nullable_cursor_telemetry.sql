PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_ingestion_cursors` (
	`stream_key` text PRIMARY KEY NOT NULL,
	`next_ledger` integer,
	`updated_at` text NOT NULL,
	`last_polled_at` text,
	`last_poll_status` text,
	`last_poll_error_code` text,
	`latest_ledger` integer,
	`oldest_ledger` integer
);
--> statement-breakpoint
INSERT INTO `__new_ingestion_cursors`("stream_key", "next_ledger", "updated_at", "last_polled_at", "last_poll_status", "last_poll_error_code", "latest_ledger", "oldest_ledger") SELECT "stream_key", "next_ledger", "updated_at", "last_polled_at", "last_poll_status", "last_poll_error_code", "latest_ledger", "oldest_ledger" FROM `ingestion_cursors`;--> statement-breakpoint
DROP TABLE `ingestion_cursors`;--> statement-breakpoint
ALTER TABLE `__new_ingestion_cursors` RENAME TO `ingestion_cursors`;--> statement-breakpoint
PRAGMA foreign_keys=ON;