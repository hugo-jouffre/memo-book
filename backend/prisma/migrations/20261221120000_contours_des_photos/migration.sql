-- **Les contours des photos** (21/12/2026).
--
-- Le trait dessiné à la main autour de chaque photo devient un réglage du
-- carnet, dans « Extras ». Éteint par défaut, carnets existants compris : ces
-- petits traits noirs dégradaient le style (retour de Gaëlle). Le gabarit le
-- lit dans `photo_frames_enabled` (`services/bookSettings.ts`).
ALTER TABLE "memos" ADD COLUMN "photoFramesEnabled" BOOLEAN NOT NULL DEFAULT false;
