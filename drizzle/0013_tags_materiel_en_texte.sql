-- Parc matériel : les tags de la catégorie « materiel » deviennent des lignes du champ texte farms.equipment
-- (une ligne par matériel), puis la catégorie est retirée des vocabulaires.
UPDATE `farms` f
JOIN (
  SELECT ft.`farm_id`, GROUP_CONCAT(t.`name` ORDER BY t.`name` SEPARATOR '\n') AS `lines`
  FROM `farm_tags` ft JOIN `tags` t ON t.`id` = ft.`tag_id`
  WHERE t.`category` = 'materiel'
  GROUP BY ft.`farm_id`
) m ON m.`farm_id` = f.`id`
SET f.`equipment` = IF(f.`equipment` IS NULL OR f.`equipment` = '', m.`lines`, CONCAT(f.`equipment`, '\n', m.`lines`));
--> statement-breakpoint
DELETE ft FROM `farm_tags` ft JOIN `tags` t ON t.`id` = ft.`tag_id` WHERE t.`category` = 'materiel';
--> statement-breakpoint
DELETE pt FROM `person_tags` pt JOIN `tags` t ON t.`id` = pt.`tag_id` WHERE t.`category` = 'materiel';
--> statement-breakpoint
DELETE FROM `tags` WHERE `category` = 'materiel';
