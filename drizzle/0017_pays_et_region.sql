ALTER TABLE `farms` MODIFY COLUMN `geo_precision` enum('adresse','rue','lieu-dit','commune','departement','region','pays','ferme');--> statement-breakpoint
ALTER TABLE `persons` MODIFY COLUMN `geo_precision` enum('adresse','rue','lieu-dit','commune','departement','region','pays','ferme');--> statement-breakpoint
ALTER TABLE `farms` ADD `country` varchar(2) DEFAULT 'FR' NOT NULL;--> statement-breakpoint
ALTER TABLE `farms` ADD `region` varchar(255);--> statement-breakpoint
ALTER TABLE `persons` ADD `country` varchar(2) DEFAULT 'FR' NOT NULL;--> statement-breakpoint
ALTER TABLE `persons` ADD `region` varchar(255);--> statement-breakpoint
ALTER TABLE `structures` ADD `country` varchar(2) DEFAULT 'FR' NOT NULL;--> statement-breakpoint
ALTER TABLE `structures` ADD `region` varchar(255);--> statement-breakpoint
CREATE INDEX `farms_country_idx` ON `farms` (`country`);