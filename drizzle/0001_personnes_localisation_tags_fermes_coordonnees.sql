CREATE TABLE `person_tags` (
	`person_id` bigint unsigned NOT NULL,
	`tag_id` bigint unsigned NOT NULL,
	CONSTRAINT `person_tags_person_id_tag_id_pk` PRIMARY KEY(`person_id`,`tag_id`)
);
--> statement-breakpoint
ALTER TABLE `farms` ADD `email` varchar(255);--> statement-breakpoint
ALTER TABLE `farms` ADD `phone` varchar(32);--> statement-breakpoint
ALTER TABLE `farms` ADD `review_note` varchar(500);--> statement-breakpoint
ALTER TABLE `persons` ADD `city` varchar(255);--> statement-breakpoint
ALTER TABLE `persons` ADD `postal_code` varchar(10);--> statement-breakpoint
ALTER TABLE `persons` ADD `department` varchar(3);--> statement-breakpoint
ALTER TABLE `persons` ADD `lat` decimal(9,6);--> statement-breakpoint
ALTER TABLE `persons` ADD `lng` decimal(9,6);--> statement-breakpoint
ALTER TABLE `persons` ADD `review_note` varchar(500);--> statement-breakpoint
ALTER TABLE `person_tags` ADD CONSTRAINT `person_tags_person_id_persons_id_fk` FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `person_tags` ADD CONSTRAINT `person_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `person_tags_tag_idx` ON `person_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `farms_phone_idx` ON `farms` (`phone`);--> statement-breakpoint
CREATE INDEX `farms_email_idx` ON `farms` (`email`);