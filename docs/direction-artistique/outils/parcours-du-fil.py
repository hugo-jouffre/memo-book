"""
Le fil pointillé d'un carnet, mesuré depuis ses tirets (sortie de `traces-pdf.swift`).

    python3 parcours-du-fil.py traces.json elements.json

`elements.json` est la sortie d'`analyse-geometrie.py` : les photos, cartes et
stickers de chaque page. Les couleurs sont celles du carnet Maÿlis —
Philippines : le fil en orange-brun (0,72 ; 0,43 ; 0,09), le récit en bleu
(0 ; 0,2 ; 0,63), vectorisé glyphe par glyphe. Les pages impaires sont à gauche.

Quatre réponses : sur combien de pages il est ; où tombent ses tirets (sous un
bloc, à côté, dans une rangée vide, à la hauteur du récit) ; à quelle hauteur
et par rapport au récit ; s'il se raccorde d'une page à l'autre.
"""
import json, math, sys
from collections import Counter, defaultdict
from statistics import median

T = json.load(open(sys.argv[1]))
E = {int(p): l for p, l in json.load(open(sys.argv[2])).items()}
W, H = 437, 612
PAGES = range(4, 49)


def couleur(t, c):
    return t.get("rempli") and len(t["couleur"]) == 3 and all(abs(t["couleur"][i] - c[i]) < 0.03 for i in range(3))


fil, texte = defaultdict(list), defaultdict(list)
for t in T:
    x, y, w, h = t["boite"]
    if couleur(t, (0.72, 0.43, 0.09)) and max(w, h) <= 60:
        fil[t["page"]].append((x + w / 2, H - y - h / 2))
    elif couleur(t, (0, 0.2, 0.63)) and max(w, h) < 30:
        texte[t["page"]].append((x, H - y - h, x + w, H - y))


def blocs(p):
    """Les boîtes englobantes des photos, cartes et stickers de la page."""
    out = []
    for x in E.get(p, []):
        if x["genre"] not in ("photo", "carte", "sticker") or (x["genre"] == "photo" and x["w"] < 44):
            continue
        a = math.radians(abs(x["tilt"]))
        bw, bh = x["w"] * math.cos(a) + x["h"] * math.sin(a), x["w"] * math.sin(a) + x["h"] * math.cos(a)
        out.append((x["cx"] - bw / 2, H - x["cy"] - bh / 2, x["cx"] + bw / 2, H - x["cy"] + bh / 2, x["genre"]))
    return out


def lignes(p):
    """Les lignes de récit : les glyphes regroupés par rangée de 6 pt."""
    r = defaultdict(list)
    for g in texte.get(p, []):
        r[round((g[1] + g[3]) / 2 / 6)].append(g)
    return [(min(a[0] for a in l), min(a[1] for a in l), max(a[2] for a in l), max(a[3] for a in l)) for l in r.values() if len(l) >= 3]


avec = [p for p in PAGES if fil.get(p)]
print(f"pages avec le fil : {len(avec)} sur {len(PAGES)} | sans : {[p for p in PAGES if p not in avec]}")

# 1. Où tombent les tirets.
tot, hauteur, parRecit, centres = Counter(), Counter(), Counter(), []
for p in avec:
    B, Tx, L = blocs(p), texte.get(p, []), lignes(p)
    for x, y in fil[p]:
        if any(b[0] <= x <= b[2] and b[1] <= y <= b[3] for b in B):
            tot["sous un bloc"] += 1
        elif any(b[1] <= y <= b[3] for b in B):
            tot["à côté d'un bloc, à sa hauteur"] += 1
        elif any(t[1] - 2 <= y <= t[3] + 2 for t in Tx):
            tot["à la hauteur d'une ligne de récit"] += 1
        else:
            tot["dans une rangée vide"] += 1
    ymed = median(y for _, y in fil[p])
    centres.append(ymed / H * 100)
    hauteur["+".join(sorted(set(b[4] for b in B if b[1] <= ymed <= b[3]))) or "aucun bloc"] += 1
    if L:
        haut, bas = min(l[1] for l in L), max(l[3] for l in L)
        parRecit["sous tout le récit" if ymed > bas else "au-dessus de tout le récit" if ymed < haut else "entre deux blocs de récit"] += 1
    else:
        parRecit["page sans récit"] += 1
n = sum(tot.values())
print("où sont ses tirets : " + " | ".join(f"{k} {v / n * 100:.0f} %" for k, v in tot.most_common()))
print("à la hauteur de son centre :", dict(hauteur.most_common()))
print("par rapport au récit :", dict(parRecit.most_common()))
cs = sorted(centres)
print(f"hauteur de son centre, depuis le haut : q1 {cs[len(cs) // 4]:.0f} %, médiane {median(cs):.0f} %, q3 {cs[3 * len(cs) // 4]:.0f} % | moitié basse : {sum(c > 50 for c in cs)}/{len(cs)}")

# 2. Les pages sans fil sont-elles plus pleines ?
def occupee(p):
    """La part de la page couverte par le récit et les blocs, par rangées de 2 pt."""
    rangs = [[] for _ in range(H // 2)]
    for (x0, y0, x1, y1) in texte.get(p, []):
        for r in range(max(0, int(y0 // 2)), min(len(rangs), int(y1 // 2) + 1)):
            rangs[r].append((x0, x1))
    for (x0, y0, x1, y1, _) in blocs(p):
        for r in range(max(0, int(y0 // 2)), min(len(rangs), int(y1 // 2) + 1)):
            rangs[r].append((max(0, x0), min(W, x1)))
    total = 0
    for l in rangs:
        fin = -1
        for a, b in sorted(l):
            a = max(a, fin)
            if b > a:
                total += b - a
                fin = b
    return total / (W * len(rangs)) * 100
print(f"part de la page occupée : avec le fil, médiane {median(occupee(p) for p in avec):.0f} % | sans, {median(occupee(p) for p in PAGES if p not in avec):.0f} %")

# 3. Les bords et les raccords.
def grappes(ys, pas=30):
    out = []
    for y in sorted(ys):
        if out and y - out[-1][-1] <= pas:
            out[-1].append(y)
        else:
            out.append([y])
    return [sum(g) / len(g) / H * 100 for g in out]
M = 24
bords = {p: (grappes([y for x, y in fil[p] if x < M]), grappes([y for x, y in fil[p] if x > W - M])) for p in avec}
print(f"atteint les deux bords : {sum(1 for g, d in bords.values() if g and d)} pages | un seul : {sum(1 for g, d in bords.values() if bool(g) != bool(d))}")
def raccords(paires, nom):
    ecarts = []
    for a, b in paires:
        sort, entre = bords.get(a, ([], []))[1], bords.get(b, ([], []))[0]
        if sort and entre:
            ecarts.append(min(abs(x - y) for x in sort for y in entre))
    print(f"{nom} : {len(ecarts)} où il sort d'une page et entre dans la suivante | à la même hauteur (3 % près) : {sum(e <= 3 for e in ecarts)} | écarts {sorted(round(e) for e in ecarts)}")
raccords([(g, g + 1) for g in range(5, 48, 2)], "au pli")
raccords([(d, d + 1) for d in range(4, 48, 2)], "à la tourne")
