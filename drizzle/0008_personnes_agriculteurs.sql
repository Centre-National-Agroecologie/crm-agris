ALTER TABLE `persons` ADD `is_farmer` boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Les contacts de fermes existants sont agriculteurs
UPDATE `persons` SET `is_farmer` = true WHERE `id` IN (SELECT `person_id` FROM `farm_contacts`);
