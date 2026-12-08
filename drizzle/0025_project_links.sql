CREATE TABLE `project_links` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`url` varchar(2048) NOT NULL,
	`label` varchar(255),
	`kind` enum('triple_performance','website','article','video','other') NOT NULL DEFAULT 'other',
	`title` varchar(500),
	`description` text,
	`image_url` varchar(2048),
	`site_name` varchar(255),
	`favicon_url` varchar(2048),
	`preview_fetched_at` datetime,
	`published_at` datetime,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `project_links_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `project_links` ADD CONSTRAINT `project_links_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `project_links_project_idx` ON `project_links` (`project_id`);