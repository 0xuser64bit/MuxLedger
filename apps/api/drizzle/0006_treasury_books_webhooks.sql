CREATE TABLE `refunds` (
	`event_id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`asset_contract_id` text NOT NULL,
	`payment_ref` text NOT NULL,
	`to_address` text NOT NULL,
	`amount_minor` text NOT NULL,
	`tx_hash` text NOT NULL,
	`ledger` integer NOT NULL,
	`event_ledger_closed_at` text NOT NULL,
	`ingested_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_contract_payment_ref_unique` ON `refunds` (`contract_id`,`payment_ref`);--> statement-breakpoint
CREATE INDEX `refunds_tx_hash_idx` ON `refunds` (`tx_hash`);--> statement-breakpoint
CREATE TABLE `treasury_movements` (
	`event_id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`asset_contract_id` text NOT NULL,
	`direction` text NOT NULL,
	`counterparty` text NOT NULL,
	`amount_minor` text NOT NULL,
	`tx_hash` text NOT NULL,
	`ledger` integer NOT NULL,
	`event_ledger_closed_at` text NOT NULL,
	`ingested_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `treasury_movements_ledger_idx` ON `treasury_movements` (`ledger`,`event_id`);--> statement-breakpoint
CREATE INDEX `treasury_movements_tx_hash_idx` ON `treasury_movements` (`tx_hash`);--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`payload` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer NOT NULL,
	`next_attempt_at` text NOT NULL,
	`last_response` text,
	`created_at` text NOT NULL,
	`delivered_at` text
);
--> statement-breakpoint
CREATE INDEX `webhook_deliveries_due_idx` ON `webhook_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_created_at_idx` ON `webhook_deliveries` (`created_at`);--> statement-breakpoint
ALTER TABLE `chain_payments` ADD `payment_ref` text;--> statement-breakpoint
CREATE UNIQUE INDEX `chain_payments_payment_ref_unique` ON `chain_payments` (`payment_ref`);--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `balance_minor` text;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `balance_modified_ledger` integer;--> statement-breakpoint
ALTER TABLE `ingestion_cursors` ADD `balance_checked_at` text;