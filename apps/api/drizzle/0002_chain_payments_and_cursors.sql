CREATE TABLE `chain_payments` (
	`event_id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`asset_contract_id` text NOT NULL,
	`muxed_id` text NOT NULL,
	`destination_id` text,
	`from_address` text NOT NULL,
	`amount_minor` text NOT NULL,
	`tx_hash` text NOT NULL,
	`ledger` integer NOT NULL,
	`transaction_index` integer NOT NULL,
	`operation_index` integer NOT NULL,
	`event_ledger_closed_at` text NOT NULL,
	`ingested_at` text NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `chain_payments_contract_muxed_id_idx` ON `chain_payments` (`contract_id`,`muxed_id`);--> statement-breakpoint
CREATE INDEX `chain_payments_destination_id_idx` ON `chain_payments` (`destination_id`);--> statement-breakpoint
CREATE INDEX `chain_payments_ledger_idx` ON `chain_payments` (`ledger`);--> statement-breakpoint
CREATE TABLE `ingestion_cursors` (
	`stream_key` text PRIMARY KEY NOT NULL,
	`next_ledger` integer NOT NULL,
	`updated_at` text NOT NULL
);
