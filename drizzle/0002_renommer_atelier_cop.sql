-- Custom SQL migration file, put your code below! ---- Atelier « Céréales et oléoprotéagineux (COP) » renommé « Grandes cultures » (les fermes gardent leur tag : même id).
-- Sans effet si « Grandes cultures » existe déjà (contrainte d'unicité catégorie + nom).
UPDATE `tags` AS t
LEFT JOIN `tags` AS g ON g.`category` = 'atelier' AND g.`name` = 'Grandes cultures'
SET t.`name` = 'Grandes cultures'
WHERE t.`category` = 'atelier' AND t.`name` = 'Céréales et oléoprotéagineux (COP)' AND g.`id` IS NULL;
