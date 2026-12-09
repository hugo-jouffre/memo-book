/**
 * La croisière de Gaëlle telle que l'analyse la rendait quand son dos de
 * couverture a été imprimé (Hugo, 09/12/2026) : deux traversées racontées
 * (Savone, Barcelone), une arrivée « à pied » à Cadix qui n'est que le chemin
 * du port au centre, un site de Gibraltar rangé sous le Royaume-Uni, et cinq
 * jambes que le récit tait. Les traits du PDF imprimé le disent : deux jambes
 * aux tirets du bateau, une au pointillé de la marche, cinq au trait plein.
 */
type Lieu = { nom: string; pays: string; lat: number; lon: number; genre: string };
const lieu = (nom: string, pays: string, lat: number, lon: number, genre = "ville"): Lieu => ({ nom, pays, lat, lon, genre });

export const villes = {
  limoux: lieu("Limoux", "FR", 43.05, 2.22),
  marseille: lieu("Marseille", "FR", 43.296, 5.37),
  savone: lieu("Savone", "IT", 44.31, 8.48),
  barcelone: lieu("Barcelone", "ES", 41.385, 2.173),
  gibraltar: lieu("Gibraltar", "GI", 36.14, -5.353),
  lisbonne: lieu("Lisbonne", "PT", 38.722, -9.139),
  cadix: lieu("Cadix", "ES", 36.527, -6.289),
  malaga: lieu("Malaga", "ES", 36.72, -4.42),
  ibiza: lieu("Ibiza", "ES", 38.907, 1.432),
};
export const portDeCadix = lieu("Port de Cadix", "ES", 36.535, -6.29, "site");

export const trajet = (depart: Lieu, arrivee: Lieu, mode: string) => ({ depart, arrivee, mode });
export const etapeA = (l: Lieu, trajets: unknown[] = [], lieux: Lieu[] = []) => ({ analyse: { lieu: l, lieux, trajets } });

const v = villes;
export const croisiere = [
  etapeA(v.marseille, [trajet(v.limoux, v.marseille, "voiture")]),
  etapeA(v.savone, [trajet(v.marseille, v.savone, "bateau")]),
  etapeA(v.barcelone, [trajet(v.savone, v.barcelone, "bateau")]),
  etapeA(v.gibraltar, [], [lieu("Rocher de Gibraltar", "GB", 36.125, -5.343, "site")]),
  etapeA(v.lisbonne),
  etapeA(v.cadix, [trajet(portDeCadix, v.cadix, "pied")]),
  etapeA(v.malaga),
  etapeA(v.ibiza),
  etapeA(v.marseille),
];
