-- Personnes sans localisation propre (aucun point, ou seulement le chef-lieu du département) :
-- placées au point de la ferme dont elles sont contact (principale d'abord, puis la plus ancienne).
UPDATE `persons` p
JOIN (
  SELECT person_id, lat, lng FROM (
    SELECT fc.person_id, f.lat, f.lng,
           ROW_NUMBER() OVER (PARTITION BY fc.person_id ORDER BY fc.is_primary DESC, f.id) AS rn
    FROM `farm_contacts` fc
    JOIN `farms` f ON f.id = fc.farm_id
    WHERE f.merged_into_id IS NULL AND f.lat IS NOT NULL AND f.lng IS NOT NULL
  ) ranked WHERE rn = 1
) src ON src.person_id = p.id
SET p.lat = src.lat, p.lng = src.lng, p.geo_precision = 'ferme'
WHERE p.lat IS NULL OR p.geo_precision IN ('ferme', 'departement');
