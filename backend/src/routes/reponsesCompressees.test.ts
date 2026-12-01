import compress from "@fastify/compress";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";

/**
 * **Les réponses partent compressées** (T269, 01/12/2026).
 *
 * Mesuré sur le plus gros fil réel (« 100 jours de miel », 224 messages) :
 * l'ouverture rend 200 ko de JSON que le serveur produit en 40 ms. Le temps
 * n'est donc pas chez nous, il est sur le fil montant — 1,6 s à 1 Mb/s, 3,2 s
 * à 500 kb/s. Compressés, ces 200 ko font 18 ko.
 *
 * Ce qui se teste ici n'est pas le plugin, qui a ses propres tests, mais les
 * **trois choix** qu'on lui a donnés : ce qui se compresse, ce qui ne se
 * compresse pas, et le seuil en dessous duquel l'en-tête coûterait plus que
 * le gain.
 */
async function serveur() {
  const app = Fastify();
  await app.register(compress, { global: true, encodings: ["gzip", "deflate"], threshold: 1024 });
  // Un fil de conversation en miniature : du JSON, et plus d'un kilo-octet.
  app.get("/fil", async () => ({ messages: Array.from({ length: 200 }, (_, i) => ({ id: `bulle-${i}`, texte: "Le tram jusqu'à l'océan." })) }));
  app.get("/court", async () => ({ ok: true }));
  app.get("/photo", async (_request, reply) => {
    reply.type("image/jpeg");
    return Buffer.alloc(40_000, 7);
  });
  return app;
}

describe("les réponses de l'API", () => {
  it("partent compressées quand le client l'accepte", async () => {
    const app = await serveur();
    const nue = await app.inject({ method: "GET", url: "/fil" });
    const compressee = await app.inject({
      method: "GET",
      url: "/fil",
      headers: { "accept-encoding": "gzip" },
    });

    expect(compressee.headers["content-encoding"]).toBe("gzip");
    expect(compressee.rawPayload.length).toBeLessThan(nue.rawPayload.length / 5);
    await app.close();
  });

  /**
   * Un client qui ne l'annonce pas reçoit le même JSON en clair : le contrat
   * ne change pas, et une version d'app plus ancienne lit la réponse comme
   * avant.
   */
  it("restent lisibles telles quelles sans `Accept-Encoding`", async () => {
    const app = await serveur();
    const reponse = await app.inject({ method: "GET", url: "/fil" });

    expect(reponse.headers["content-encoding"]).toBeUndefined();
    const fil = JSON.parse(reponse.payload) as { messages: unknown[] };
    expect(fil.messages).toHaveLength(200);
    await app.close();
  });

  /**
   * ⚠️ **Une photo ne se recompresse pas.** Un JPEG est déjà compressé : le
   * refaire coûte du processeur à chaque média servi et ne gagne rien.
   */
  it("laissent les médias tranquilles", async () => {
    const app = await serveur();
    const reponse = await app.inject({
      method: "GET",
      url: "/photo",
      headers: { "accept-encoding": "gzip" },
    });

    expect(reponse.headers["content-encoding"]).toBeUndefined();
    await app.close();
  });

  /** Sous le seuil, l'en-tête de compression coûterait plus que le gain. */
  it("laissent passer les petites réponses en clair", async () => {
    const app = await serveur();
    const reponse = await app.inject({
      method: "GET",
      url: "/court",
      headers: { "accept-encoding": "gzip" },
    });

    expect(reponse.headers["content-encoding"]).toBeUndefined();
    await app.close();
  });
});
