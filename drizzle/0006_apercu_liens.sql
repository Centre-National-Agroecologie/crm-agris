ALTER TABLE `farm_links` ADD `title` varchar(500);--> statement-breakpoint
ALTER TABLE `farm_links` ADD `description` text;--> statement-breakpoint
ALTER TABLE `farm_links` ADD `image_url` varchar(2048);--> statement-breakpoint
ALTER TABLE `farm_links` ADD `site_name` varchar(255);--> statement-breakpoint
ALTER TABLE `farm_links` ADD `favicon_url` varchar(2048);--> statement-breakpoint
ALTER TABLE `farm_links` ADD `preview_fetched_at` datetime;