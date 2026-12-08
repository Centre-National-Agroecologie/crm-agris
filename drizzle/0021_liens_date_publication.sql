ALTER TABLE `history_events` MODIFY COLUMN `kind` enum('note','call','email','meeting','visit','created','updated','status_changed','merged','imported','deleted','publication') NOT NULL DEFAULT 'note';--> statement-breakpoint
ALTER TABLE `farm_links` ADD `published_at` datetime;--> statement-breakpoint
ALTER TABLE `person_links` ADD `published_at` datetime;