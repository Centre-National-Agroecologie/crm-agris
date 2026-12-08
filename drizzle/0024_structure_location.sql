ALTER TABLE `structures` ADD `lat` decimal(9,6);--> statement-breakpoint
ALTER TABLE `structures` ADD `lng` decimal(9,6);--> statement-breakpoint
ALTER TABLE `structures` ADD `geo_precision` enum('adresse','rue','lieu-dit','commune','departement','region','pays','ferme');