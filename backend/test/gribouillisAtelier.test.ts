import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { validatePayload } from "../src/services/payloadValidator.js";

/**
 * **Un trait de stylo de temps en temps** (Paul, 19/12/2026 — retour de
 * Gaëlle : « mini gribouillis à même le fond pour renforcer le côté papier »).
 *
 * Dans les 50 pages du carnet de Maÿlis, le stylo ne sert qu'à relier : les
 * boucles du fil, et une flèche d'une phrase vers ce dont elle parle. Un
 * gribouillis s'accroche donc à un titre, à une photo ou à la fin du récit,
 * un par étape au plus. Ce que le gabarit en dessine est tenu par
 * `visual/gribouillis.test.ts`.
 */
const require = createRequire(import.meta.url);
type Photo = { url: string; tape_corner?: string; label?: string };
type Gribouillis = { ou: "titre" | "photo" | "fin"; dessin: string; cote?: string };
type Jour = Record<string, unknown> & { photos: Photo[]; gribouillis?: Gribouillis };
const M = require("../../MemoBook Generator/public/mise-en-page.js") as {
  griffonner: (jours: Jour[], decorations?: number) => Jour[];
  placeGribouillis: (jour: Jour, ou: string) => { cote?: string } | null;
  DESSINS_GRIBOUILLIS: Record<string, string[]>;
};

const photo = (tape_corner = "bottom-right"): Photo => ({ url: "https://exemple.test/p.jpg", tape_corner });
const page = (extra: Record<string, unknown> = {}): Jour => ({
  title: "",
  body_html: "<p>On embarque à seize heures.</p>",
  layout_split_left: true,
  photos: [photo(), photo()],
  fun_facts: [],
  ...extra,
});
const ouverture = (extra: Record<string, unknown> = {}) => page({ title: "Un bonnet à Savone", day_intro: { day_number: "01" }, ...extra });
const etapes = (n: number) => Array.from({ length: n }, () => [ouverture(), page()]).flat();

describe("les gribouillis", () => {
  it("un par étape au plus, les trois endroits à égalité, jamais deux fois de suite le même dessin", () => {
    const poses = M.griffonner(etapes(12)).flatMap((j) => (j.gribouillis ? [j.gribouillis] : []));
    expect(poses).toHaveLength(12);
    for (const ou of ["titre", "photo", "fin"]) {
      const dessins = poses.filter((g) => g.ou === ou).map((g) => g.dessin);
      expect(dessins, ou).toHaveLength(4);
      dessins.slice(1).forEach((d, i) => expect(d).not.toBe(dessins[i]));
    }
  });

  it("aucun quand le réglage « Décorations » est à 0, ni sur une étape sans récit", () => {
    expect(M.griffonner(etapes(3), 0).some((j) => j.gribouillis)).toBe(false);
    expect(M.griffonner([page({ body_html: "", day_intro: {} }), page({ body_html: "<p> </p>" })]).some((j) => j.gribouillis)).toBe(false);
  });

  it("pose le stylo à la fin de l'étape, pas au milieu du récit", () => {
    // Ni titre ni bande : il ne reste que la fin.
    const sansBande = { layout_split_left: false, layout_story_facts: true, photos: [] };
    const jours = M.griffonner([page({ ...sansBande, day_intro: {} }), page(sansBande), page({ ...sansBande, body_html: "" })]);
    expect(jours.map((j) => j.gribouillis?.ou)).toEqual([undefined, "fin", undefined]);
  });

  it("ne souligne pas un titre dont une photo ou un sticker prend la ligne", () => {
    expect(M.placeGribouillis(ouverture(), "titre")).toEqual({});
    expect(M.placeGribouillis(page(), "titre")).toBeNull();
    for (const extra of [{ layout_recit_photo: true }, { layout_recit_deux_photos: true }, { stickers: [{ place: "title" }] }]) {
      expect(M.placeGribouillis(ouverture(extra), "titre"), JSON.stringify(extra)).toBeNull();
    }
  });

  it("tire la flèche vers la photo de gauche, sinon vers celle de droite, jamais sur un scotch, une étiquette ou un post-it", () => {
    expect(M.placeGribouillis(page(), "photo")).toEqual({});
    expect(M.placeGribouillis(page({ photos: [photo("top-right"), photo()] }), "photo")).toEqual({ cote: "droite" });
    expect(M.placeGribouillis(page({ photos: [{ ...photo(), label: "Le port" }, photo()] }), "photo")).toEqual({ cote: "droite" });
    expect(M.placeGribouillis(page({ stickers: [{ place: "band-top-left" }] }), "photo")).toEqual({ cote: "droite" });
    for (const extra of [
      { photos: [photo("top"), photo("top-left")] },
      { photos: [photo()] },
      { fun_facts: ["Un fait."] },
      { layout_split_left: false, layout_chapter_map: true },
    ]) {
      expect(M.placeGribouillis(page(extra), "photo"), JSON.stringify(extra)).toBeNull();
    }
  });

  it("ne signe pas sous une photo ni sous un sticker", () => {
    expect(M.placeGribouillis(page(), "fin")).toEqual({});
    for (const extra of [{ layout_recit_deux_photos: true }, { stickers: [{ place: "bottom-left" }] }, { stickers: [{ place: "band-top-left" }] }, { prompt: "Ton état d'esprit" }]) {
      expect(M.placeGribouillis(page(extra), "fin"), JSON.stringify(extra)).toBeNull();
    }
  });

  it("passe le barème du back-end", () => {
    const days = M.griffonner(etapes(3));
    const { errors } = validatePayload({ book_title: "Méditerranée", days });
    expect(errors.filter((e) => e.path.includes("gribouillis"))).toEqual([]);
  });
});
