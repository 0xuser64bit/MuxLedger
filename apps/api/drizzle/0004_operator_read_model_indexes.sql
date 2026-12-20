CREATE INDEX `chain_payments_newest_idx` ON `chain_payments` (`ledger`,`transaction_index`,`operation_index`,`event_id`);--> statement-breakpoint
CREATE INDEX `customers_created_at_id_idx` ON `customers` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `destinations_created_at_id_idx` ON `destinations` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `invoices_created_at_id_idx` ON `invoices` (`created_at`,`id`);