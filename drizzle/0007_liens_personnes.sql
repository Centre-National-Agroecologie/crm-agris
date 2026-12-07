CREATE TABLE `person_links` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`person_id` bigint unsigned NOT NULL,
	`url` varchar(2048) NOT NULL,
	`label` varchar(255),
	`kind` enum('triple_performance','website','article','video','other') NOT NULL DEFAULT 'other',
	`title` varchar(500),
	`description` text,
	`image_url` varchar(2048),
	`site_name` varchar(255),
	`favicon_url` varchar(2048),
	`preview_fetched_at` datetime,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `person_links_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `person_links` ADD CONSTRAINT `person_links_person_id_persons_id_fk` FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `person_links_person_idx` ON `person_links` (`person_id`);