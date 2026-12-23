DROP INDEX `chain_payments_destination_id_idx`;--> statement-breakpoint
CREATE INDEX `chain_payments_destination_amount_idx` ON `chain_payments` (`destination_id`,`amount_minor`);