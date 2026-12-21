-- **Les contours des photos** (21/12/2026).
--
-- Le trait dessiné à la main autour de chaque photo devient un réglage du
-- carnet, dans « Extras ». Allumé par défaut, carnets existants compris : tous
-- l'avaient jusqu'ici, et le voyageur le retire s'il n'en veut pas (Paul,
-- 21/12/2026). Le gabarit le lit dans `photo_frames_enabled`
-- (`services/bookSettings.ts`).
ALTER TABLE "memos" ADD COLUMN "photoFramesEnabled" BOOLEAN NOT NULL DEFAULT true;
