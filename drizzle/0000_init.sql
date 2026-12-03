CREATE TABLE `advisor_farms` (
	`advisor_id` bigint unsigned NOT NULL,
	`farm_id` bigint unsigned NOT NULL,
	`note` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `advisor_farms_advisor_id_farm_id_pk` PRIMARY KEY(`advisor_id`,`farm_id`)
);
--> statement-breakpoint
CREATE TABLE `api_tokens` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`name` varchar(255) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`last_used_at` timestamp,
	`revoked_at` timestamp,
	CONSTRAINT `api_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_tokens_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `farm_contacts` (
	`farm_id` bigint unsigned NOT NULL,
	`person_id` bigint unsigned NOT NULL,
	`role` varchar(255),
	`is_primary` boolean NOT NULL DEFAULT false,
	CONSTRAINT `farm_contacts_farm_id_person_id_pk` PRIMARY KEY(`farm_id`,`person_id`)
);
--> statement-breakpoint
CREATE TABLE `farm_duplicate_dismissals` (
	`farm_id_a` bigint unsigned NOT NULL,
	`farm_id_b` bigint unsigned NOT NULL,
	`decided_by` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `farm_duplicate_dismissals_farm_id_a_farm_id_b_pk` PRIMARY KEY(`farm_id_a`,`farm_id_b`)
);
--> statement-breakpoint
CREATE TABLE `farm_links` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`farm_id` bigint unsigned NOT NULL,
	`url` varchar(2048) NOT NULL,
	`label` varchar(255),
	`kind` enum('triple_performance','website','article','video','other') NOT NULL DEFAULT 'other',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `farm_links_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `farm_structures` (
	`farm_id` bigint unsigned NOT NULL,
	`structure_id` bigint unsigned NOT NULL,
	CONSTRAINT `farm_structures_farm_id_structure_id_pk` PRIMARY KEY(`farm_id`,`structure_id`)
);
--> statement-breakpoint
CREATE TABLE `farm_tags` (
	`farm_id` bigint unsigned NOT NULL,
	`tag_id` bigint unsigned NOT NULL,
	CONSTRAINT `farm_tags_farm_id_tag_id_pk` PRIMARY KEY(`farm_id`,`tag_id`)
);
--> statement-breakpoint
CREATE TABLE `farms` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`description` text,
	`address` varchar(500),
	`postal_code` varchar(10),
	`city` varchar(255),
	`department` varchar(3),
	`insee_code` varchar(5),
	`lat` decimal(9,6),
	`lng` decimal(9,6),
	`size_ha` decimal(10,2),
	`uth` decimal(5,2),
	`particularities` text,
	`source_person_id` bigint unsigned,
	`status` enum('active','do_not_contact') NOT NULL DEFAULT 'active',
	`status_reason` varchar(500),
	`merged_into_id` bigint unsigned,
	`created_by` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `farms_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `history_events` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`author_id` bigint unsigned,
	`kind` enum('note','call','email','meeting','visit','created','updated','status_changed','merged','imported') NOT NULL DEFAULT 'note',
	`text` text,
	`data` json,
	`origin` varchar(32) NOT NULL DEFAULT 'web',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `history_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `history_subjects` (
	`event_id` bigint unsigned NOT NULL,
	`subject_type` enum('farm','person','structure','project') NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	CONSTRAINT `history_subjects_event_id_subject_type_subject_id_pk` PRIMARY KEY(`event_id`,`subject_type`,`subject_id`)
);
--> statement-breakpoint
CREATE TABLE `person_structures` (
	`person_id` bigint unsigned NOT NULL,
	`structure_id` bigint unsigned NOT NULL,
	`role` varchar(255),
	CONSTRAINT `person_structures_person_id_structure_id_pk` PRIMARY KEY(`person_id`,`structure_id`)
);
--> statement-breakpoint
CREATE TABLE `persons` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`first_name` varchar(255),
	`last_name` varchar(255) NOT NULL,
	`phone` varchar(32),
	`email` varchar(255),
	`job_title` varchar(255),
	`notes` text,
	`is_advisor` boolean NOT NULL DEFAULT false,
	`status` enum('active','do_not_contact') NOT NULL DEFAULT 'active',
	`status_reason` varchar(500),
	`hubspot_opt_in` boolean NOT NULL DEFAULT false,
	`hubspot_contact_id` varchar(64),
	`hubspot_synced_at` timestamp,
	`created_by` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `persons_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `project_farms` (
	`project_id` bigint unsigned NOT NULL,
	`farm_id` bigint unsigned NOT NULL,
	`note` varchar(500),
	CONSTRAINT `project_farms_project_id_farm_id_pk` PRIMARY KEY(`project_id`,`farm_id`)
);
--> statement-breakpoint
CREATE TABLE `project_persons` (
	`project_id` bigint unsigned NOT NULL,
	`person_id` bigint unsigned NOT NULL,
	`note` varchar(500),
	CONSTRAINT `project_persons_project_id_person_id_pk` PRIMARY KEY(`project_id`,`person_id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`description` text,
	`start_date` datetime,
	`end_date` datetime,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `projects_name_unique` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` varchar(64) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`expires_at` datetime NOT NULL,
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `structures` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`type` enum('lycee_agricole','chambre_agriculture','institut_technique','cfppa','reseau','cooperative','association','entreprise','autre') NOT NULL DEFAULT 'autre',
	`description` text,
	`website` varchar(2048),
	`city` varchar(255),
	`department` varchar(3),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `structures_id` PRIMARY KEY(`id`),
	CONSTRAINT `structures_name_uq` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`category` enum('atelier','culture','levier','materiel','elevage','sol') NOT NULL,
	`name` varchar(255) NOT NULL,
	`source` enum('triple_performance','manual') NOT NULL DEFAULT 'manual',
	`external_id` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `tags_id` PRIMARY KEY(`id`),
	CONSTRAINT `tags_category_name_uq` UNIQUE(`category`,`name`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`picture` varchar(1024),
	`google_sub` varchar(255) NOT NULL,
	`is_admin` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`last_login_at` timestamp,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`),
	CONSTRAINT `users_google_sub_unique` UNIQUE(`google_sub`)
);
--> statement-breakpoint
ALTER TABLE `advisor_farms` ADD CONSTRAINT `advisor_farms_advisor_id_persons_id_fk` FOREIGN KEY (`advisor_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `advisor_farms` ADD CONSTRAINT `advisor_farms_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD CONSTRAINT `api_tokens_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_contacts` ADD CONSTRAINT `farm_contacts_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_contacts` ADD CONSTRAINT `farm_contacts_person_id_persons_id_fk` FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_duplicate_dismissals` ADD CONSTRAINT `farm_duplicate_dismissals_farm_id_a_farms_id_fk` FOREIGN KEY (`farm_id_a`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_duplicate_dismissals` ADD CONSTRAINT `farm_duplicate_dismissals_farm_id_b_farms_id_fk` FOREIGN KEY (`farm_id_b`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_duplicate_dismissals` ADD CONSTRAINT `farm_duplicate_dismissals_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_links` ADD CONSTRAINT `farm_links_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_structures` ADD CONSTRAINT `farm_structures_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_structures` ADD CONSTRAINT `farm_structures_structure_id_structures_id_fk` FOREIGN KEY (`structure_id`) REFERENCES `structures`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_tags` ADD CONSTRAINT `farm_tags_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farm_tags` ADD CONSTRAINT `farm_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farms` ADD CONSTRAINT `farms_source_person_id_persons_id_fk` FOREIGN KEY (`source_person_id`) REFERENCES `persons`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `farms` ADD CONSTRAINT `farms_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `history_events` ADD CONSTRAINT `history_events_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `history_subjects` ADD CONSTRAINT `history_subjects_event_id_history_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `history_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `person_structures` ADD CONSTRAINT `person_structures_person_id_persons_id_fk` FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `person_structures` ADD CONSTRAINT `person_structures_structure_id_structures_id_fk` FOREIGN KEY (`structure_id`) REFERENCES `structures`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `persons` ADD CONSTRAINT `persons_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_farms` ADD CONSTRAINT `project_farms_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_farms` ADD CONSTRAINT `project_farms_farm_id_farms_id_fk` FOREIGN KEY (`farm_id`) REFERENCES `farms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_persons` ADD CONSTRAINT `project_persons_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_persons` ADD CONSTRAINT `project_persons_person_id_persons_id_fk` FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `advisor_farms_farm_idx` ON `advisor_farms` (`farm_id`);--> statement-breakpoint
CREATE INDEX `farm_contacts_person_idx` ON `farm_contacts` (`person_id`);--> statement-breakpoint
CREATE INDEX `farm_links_farm_idx` ON `farm_links` (`farm_id`);--> statement-breakpoint
CREATE INDEX `farm_structures_structure_idx` ON `farm_structures` (`structure_id`);--> statement-breakpoint
CREATE INDEX `farm_tags_tag_idx` ON `farm_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `farms_name_idx` ON `farms` (`name`);--> statement-breakpoint
CREATE INDEX `farms_department_idx` ON `farms` (`department`);--> statement-breakpoint
CREATE INDEX `farms_status_idx` ON `farms` (`status`);--> statement-breakpoint
CREATE INDEX `history_events_occurred_idx` ON `history_events` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `history_subjects_subject_idx` ON `history_subjects` (`subject_type`,`subject_id`);--> statement-breakpoint
CREATE INDEX `person_structures_structure_idx` ON `person_structures` (`structure_id`);--> statement-breakpoint
CREATE INDEX `persons_name_idx` ON `persons` (`last_name`,`first_name`);--> statement-breakpoint
CREATE INDEX `persons_email_idx` ON `persons` (`email`);--> statement-breakpoint
CREATE INDEX `persons_phone_idx` ON `persons` (`phone`);--> statement-breakpoint
CREATE INDEX `persons_advisor_idx` ON `persons` (`is_advisor`);--> statement-breakpoint
CREATE INDEX `project_farms_farm_idx` ON `project_farms` (`farm_id`);--> statement-breakpoint
CREATE INDEX `project_persons_person_idx` ON `project_persons` (`person_id`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);