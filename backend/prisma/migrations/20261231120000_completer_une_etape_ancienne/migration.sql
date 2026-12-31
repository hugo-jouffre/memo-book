-- **Un récit peut compléter une étape ancienne** (T337-D2, 31/12/2026).
--
-- `continuesPreviousStep` ne savait dire que « comme le précédent » : « j'ai
-- oublié de dire qu'à Kyoto… », dit trois étapes plus tard, ouvrait une étape de
-- plus. On retient maintenant le récit qui porte l'étape complétée, et non le
-- numéro ni l'identifiant de celle-ci : les étapes se recalculent, pas lui.
--
-- Sans clé étrangère, et c'est voulu : si ce récit est effacé, ceux qui le
-- complétaient restent ensemble (`groupIntoSteps`).
ALTER TABLE "entries" ADD COLUMN "completesEntryId" TEXT;
