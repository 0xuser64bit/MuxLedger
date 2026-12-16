CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`external_ref` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_external_ref_unique` ON `customers` (`external_ref`);--> statement-breakpoint
CREATE TABLE `destinations` (
	`id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`muxed_id` text NOT NULL,
	`address` text NOT NULL,
	`customer_id` text NOT NULL,
	`invoice_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `destinations_address_unique` ON `destinations` (`address`);--> statement-breakpoint
CREATE UNIQUE INDEX `destinations_contract_muxed_id_unique` ON `destinations` (`contract_id`,`muxed_id`);--> statement-breakpoint
CREATE INDEX `destinations_customer_id_idx` ON `destinations` (`customer_id`);--> statement-breakpoint
CREATE INDEX `destinations_invoice_id_idx` ON `destinations` (`invoice_id`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`reference` text NOT NULL,
	`asset_contract_id` text NOT NULL,
	`amount_minor` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_reference_unique` ON `invoices` (`reference`);--> statement-breakpoint
CREATE INDEX `invoices_customer_id_idx` ON `invoices` (`customer_id`);