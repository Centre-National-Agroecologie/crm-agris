CREATE TABLE `oauth_clients` (
	`id` varchar(64) NOT NULL,
	`name` varchar(255) NOT NULL,
	`redirect_uris` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `oauth_clients_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_codes` (
	`id` varchar(64) NOT NULL,
	`client_id` varchar(64) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`redirect_uri` text NOT NULL,
	`code_challenge` varchar(128) NOT NULL,
	`expires_at` datetime NOT NULL,
	`used_at` datetime,
	CONSTRAINT `oauth_codes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `client_id` varchar(64);--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `expires_at` datetime;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `refresh_hash` varchar(64);--> statement-breakpoint
ALTER TABLE `api_tokens` ADD CONSTRAINT `api_tokens_refresh_hash_unique` UNIQUE(`refresh_hash`);--> statement-breakpoint
ALTER TABLE `oauth_codes` ADD CONSTRAINT `oauth_codes_client_id_oauth_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_codes` ADD CONSTRAINT `oauth_codes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD CONSTRAINT `api_tokens_client_id_oauth_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_clients`(`id`) ON DELETE cascade ON UPDATE no action;