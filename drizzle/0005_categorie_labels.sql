ALTER TABLE `tags` MODIFY COLUMN `category` enum('atelier','culture','levier','materiel','elevage','sol','label') NOT NULL;--> statement-breakpoint
-- « Agriculture biologique » est un label, pas un levier (les fermes gardent leur tag : même id)
UPDATE `tags` AS t
LEFT JOIN `tags` AS l ON l.`category` = 'label' AND l.`name` = 'Agriculture biologique'
SET t.`category` = 'label'
WHERE t.`category` = 'levier' AND t.`name` = 'Agriculture biologique' AND l.`id` IS NULL;
