-- Élevages : vocabulaire aligné sur les thématiques de la page « Élevage » de Triple Performance
-- (https://wiki.tripleperformance.fr/wiki/Élevage), l'aviculture étant distinguée entre chair et oeufs.
-- Les anciens tags sont renommés (les fiches gardent leurs tags).
UPDATE `tags` SET `name` = 'Élevage bovin lait', `source` = 'triple_performance', `external_id` = 'Élevage bovin lait' WHERE `category` = 'elevage' AND `name` = 'Vaches laitières';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage bovin viande', `source` = 'triple_performance', `external_id` = 'Élevage bovin viande' WHERE `category` = 'elevage' AND `name` = 'Vaches allaitantes';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage ovin lait', `source` = 'triple_performance', `external_id` = 'Élevage ovin lait' WHERE `category` = 'elevage' AND `name` = 'Brebis laitières';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage ovin viande', `source` = 'triple_performance', `external_id` = 'Élevage ovin viande' WHERE `category` = 'elevage' AND `name` = 'Brebis allaitantes';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage caprin', `source` = 'triple_performance', `external_id` = 'Élevage caprin' WHERE `category` = 'elevage' AND `name` = 'Chèvres';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage porcin', `source` = 'triple_performance', `external_id` = 'Élevage porcin' WHERE `category` = 'elevage' AND `name` = 'Porcs';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Élevage équin', `source` = 'triple_performance', `external_id` = 'Élevage équin' WHERE `category` = 'elevage' AND `name` = 'Équins';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Aviculture (chair)', `source` = 'triple_performance', `external_id` = 'Aviculture' WHERE `category` = 'elevage' AND `name` = 'Volailles de chair';--> statement-breakpoint
UPDATE `tags` SET `name` = 'Aviculture (oeufs)', `source` = 'triple_performance', `external_id` = 'Aviculture' WHERE `category` = 'elevage' AND `name` = 'Poules pondeuses';--> statement-breakpoint
-- Thématiques absentes jusqu'ici, et élevages génériques (type pas encore connu : lait ou viande, chair ou oeufs)
INSERT IGNORE INTO `tags` (`category`, `name`, `source`, `external_id`) VALUES
  ('elevage', 'Aviculture', 'triple_performance', 'Aviculture'),
  ('elevage', 'Élevage bovin', 'manual', NULL),
  ('elevage', 'Élevage ovin', 'manual', NULL),
  ('elevage', 'Aviculture (chair)', 'triple_performance', 'Aviculture'),
  ('elevage', 'Aviculture (oeufs)', 'triple_performance', 'Aviculture'),
  ('elevage', 'Canards', 'triple_performance', 'Canard'),
  ('elevage', 'Cuniculture', 'triple_performance', 'Cuniculture'),
  ('elevage', 'Polyculture élevage', 'triple_performance', 'Polyculture-élevage'),
  ('elevage', 'Production fourragère', 'triple_performance', 'Production fourragère'),
  ('elevage', 'Élevage bovin lait', 'triple_performance', 'Élevage bovin lait'),
  ('elevage', 'Élevage bovin viande', 'triple_performance', 'Élevage bovin viande'),
  ('elevage', 'Élevage caprin', 'triple_performance', 'Élevage caprin'),
  ('elevage', 'Élevage ovin lait', 'triple_performance', 'Élevage ovin lait'),
  ('elevage', 'Élevage ovin viande', 'triple_performance', 'Élevage ovin viande'),
  ('elevage', 'Élevage porcin', 'triple_performance', 'Élevage porcin'),
  ('elevage', 'Élevage équin', 'triple_performance', 'Élevage équin');--> statement-breakpoint
-- Apiculture : hors de la liste, retirée si aucune fiche ne l'utilise
DELETE FROM `tags` WHERE `category` = 'elevage' AND `name` = 'Apiculture'
  AND `id` NOT IN (SELECT `tag_id` FROM `farm_tags`) AND `id` NOT IN (SELECT `tag_id` FROM `person_tags`);
