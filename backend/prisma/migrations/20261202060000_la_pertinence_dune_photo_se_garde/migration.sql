-- **La pertinence d'une photo se garde** (T322, 02/12/2026).
--
-- Elle était recalculée à chaque composition et jetée. Un carnet se
-- recomposant 33 fois en production, on payait 33 fois un jugement qui ne
-- change presque jamais : 1,69 $ au lieu de 6 ¢ sur « 100 jours de miel ».
--
-- Deux colonnes et pas une : la note ne vaut rien sans le récit contre lequel
-- elle a été rendue. Voir le commentaire du schéma.
ALTER TABLE "entries" ADD COLUMN "photoRelevance" INTEGER;
ALTER TABLE "entries" ADD COLUMN "photoRelevanceKey" TEXT;
