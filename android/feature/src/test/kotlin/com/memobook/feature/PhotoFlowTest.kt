package com.memobook.feature

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * **Une photo choisie part en JPEG, et à la taille du carnet** — le jumeau de
 * `PhotoEncodingTests.swift` (Hugo, 11/11/2026 ; T320, 30/11/2026).
 *
 * Deux règles se croisent ici. Le **format** : un téléphone réglé sur « HEIF »
 * garde ses photos en HEIC, que le Chromium qui compose le carnet ne décode
 * pas — elles manquaient au livre alors qu'elles s'affichaient dans l'app. La
 * **taille** : le serveur ramène chaque photo à 2400 px pour le carnet, donc
 * tout ce qu'on envoie au-delà est monté puis jeté à l'arrivée.
 *
 * Le décodage lui-même appartient à Android (`BitmapFactory`) et se vérifie
 * sur l'émulateur ; ici, sur la JVM, on vérifie ce qui le précède et ce qui le
 * suit : l'arithmétique de la réduction, et les replis qui ne doivent jamais
 * perdre la photo.
 */
class PhotoFlowTest {
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 1, 2, 3)

    @Test
    fun `rend un jpeg inchange`() {
        assertSame(jpeg, PhotoFlow.galleryJpeg(jpeg))
    }

    @Test
    fun `rend les octets d'origine quand le decodage n'aboutit pas`() {
        val unreadable = "ni une image ni rien du tout".toByteArray()

        assertTrue(PhotoFlow.galleryJpeg(unreadable).contentEquals(unreadable))
    }

    // La réduction — l'arithmétique, celle qui décide combien d'octets partent.

    @Test
    fun `une photo de douze megapixels se decode sans sous-echantillonnage`() {
        // 4032 / 2 = 2016, sous les 2400 que le serveur garde : diviser par
        // deux perdrait de la matière, on décode donc la photo entière et
        // c'est la mise à l'échelle qui fait le travail.
        assertEquals(1, PhotoFlow.sampleSize(4032, 3024))
    }

    @Test
    fun `une photo de cinquante megapixels se decode a demi`() {
        // 8160 / 2 = 4080, encore au-dessus de 2400 : le palier est pris, et
        // la mémoire demandée est divisée par quatre.
        assertEquals(2, PhotoFlow.sampleSize(8160, 6120))
    }

    @Test
    fun `le cote decode reste sous le double de la borne`() {
        // C'est ce qui remplace le garde-fou mémoire à 8000 px : quelle que
        // soit la photo, on ne décode jamais plus de 4800 px de côté.
        for (side in listOf(2_400, 2_401, 4_799, 4_800, 8_160, 20_000, 65_535)) {
            val decoded = side / PhotoFlow.sampleSize(side, side)

            assertTrue(decoded < 2 * PhotoFlow.MAX_SIDE, "$side donne $decoded")
        }
    }

    @Test
    fun `une photo deja petite ne se sous-echantillonne pas`() {
        assertEquals(1, PhotoFlow.sampleSize(1_600, 1_200))
    }

    @Test
    fun `une definition absurde ne fait pas boucler le calcul`() {
        assertEquals(1, PhotoFlow.sampleSize(0, 0))
        assertEquals(1, PhotoFlow.sampleSize(-1, -1))
        assertEquals(1, PhotoFlow.sampleSize(4_032, 3_024, maxSide = 0))
    }

    @Test
    fun `le grand cote arrive a la borne, le rapport est garde`() {
        assertEquals(2_400 to 1_800, PhotoFlow.scaledSize(4_032, 3_024))
    }

    @Test
    fun `une photo verticale est bornee sur sa hauteur`() {
        assertEquals(1_800 to 2_400, PhotoFlow.scaledSize(3_024, 4_032))
    }

    @Test
    fun `une photo qui tient deja revient telle quelle`() {
        // ⚠️ On ne grandit jamais une photo : une vignette de 800 px reste à
        // 800. L'agrandir ne rendrait aucun détail et coûterait des octets.
        assertEquals(800 to 600, PhotoFlow.scaledSize(800, 600))
        assertEquals(2_400 to 1_000, PhotoFlow.scaledSize(2_400, 1_000))
    }

    @Test
    fun `l'apercu vise 1200 px, pas 2400`() {
        // La borne de l'aperçu est la moitié de celle du carnet : c'est ce qui
        // fait passer six photos de 7 Mo à 1,4 (T309).
        assertEquals(1_200 to 900, PhotoFlow.scaledSize(4_032, 3_024, maxSide = PhotoFlow.PREVIEW_SIDE))
    }

    @Test
    fun `l'apercu d'une image illisible n'est pas invente`() {
        // ⚠️ `null` et non les octets d'origine, à la différence de
        // `galleryJpeg` : l'appelant doit pouvoir distinguer « voici un aperçu
        // plus léger » de « il n'y en a pas », pour envoyer la photo entière
        // sans annoncer `lightweight` au serveur.
        assertNull(PhotoFlow.previewJpeg("ni une image ni rien du tout".toByteArray()))
    }

    @Test
    fun `une photo deja plus legere que son apercu reste entiere`() {
        // Un JPEG minuscule : décoder puis réencoder ne gagnerait rien, et
        // ferait payer un envoi en deux temps pour rien.
        assertNull(PhotoFlow.previewJpeg(jpeg))
    }

    @Test
    fun `un panorama tres etroit garde au moins un pixel`() {
        // 24000 × 3 : le petit côté tombe à 0,3 px. Un Bitmap de hauteur
        // nulle est refusé par Android, et perdre la photo pour un arrondi
        // serait absurde.
        val (width, height) = PhotoFlow.scaledSize(24_000, 3)

        assertEquals(2_400, width)
        assertTrue(height >= 1, "hauteur $height")
    }
}
