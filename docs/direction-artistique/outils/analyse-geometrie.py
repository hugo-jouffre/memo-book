"""
Distributions tirées de la géométrie d'un carnet (sortie de `geometrie-pdf.swift`).

    python3 analyse-geometrie.py geom.json elements.json          # résumé
    python3 analyse-geometrie.py geom.json elements.json pages    # page par page

Le tri des images repose sur les signatures du carnet Maÿlis — Philippines :
la texture de papier des cartes et des étiquettes (2697 × 1960), la pince
(366 × 365), les photos sans couche alpha. Pour un autre carnet, relever
d'abord ses propres signatures. Les pages impaires sont à gauche.
"""
import json, sys, math
from collections import Counter, defaultdict
d = json.load(open(sys.argv[1]))
W, H = d["pages"][0]["w"], d["pages"][0]["h"]
PAPIER = (2697, 1960); PINCE = (366, 365)

def quad(cx, cy, w, h, ang):
    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    return [(cx + x * c - y * s, cy + x * s + y * c) for x, y in ((-w/2, -h/2), (w/2, -h/2), (w/2, h/2), (-w/2, h/2))]
def aire(p):
    return abs(sum(p[i][0] * p[(i+1) % len(p)][1] - p[(i+1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2 if len(p) >= 3 else 0
def couper(sujet, fenetre):
    # Sutherland–Hodgman, fenêtre convexe orientée dans le sens direct
    def cote(p, a, b): return (b[0]-a[0]) * (p[1]-a[1]) - (b[1]-a[1]) * (p[0]-a[0])
    if sum((fenetre[(i+1) % len(fenetre)][0]-fenetre[i][0]) * (fenetre[(i+1) % len(fenetre)][1]+fenetre[i][1]) for i in range(len(fenetre))) > 0:
        fenetre = fenetre[::-1]
    out = sujet
    for i in range(len(fenetre)):
        a, b = fenetre[i], fenetre[(i+1) % len(fenetre)]
        entree, out = out, []
        for j in range(len(entree)):
            p, q = entree[j], entree[(j+1) % len(entree)]
            cp, cq = cote(p, a, b), cote(q, a, b)
            if cp >= 0: out.append(p)
            if (cp >= 0) != (cq >= 0):
                t = cp / (cp - cq); out.append((p[0] + t * (q[0]-p[0]), p[1] + t * (q[1]-p[1])))
        if not out: return []
    return out
PAGE = [(0, 0), (W, 0), (W, H), (0, H)]

elements = defaultdict(list)
for rang, e in enumerate(d["images"]):
    a, b, c, dd, tx, ty = e["m"]
    w, h = math.hypot(a, b), math.hypot(c, dd)
    ang = math.degrees(math.atan2(b, a))
    cx, cy = tx + (a + c) / 2, ty + (b + dd) / 2
    px = tuple(e["px"]); k = e.get("clip")
    plein = (not k) or (k[2] >= W * 0.98 and k[3] >= H * 0.98)
    # une photo enregistrée couchée : l'angle utile est l'écart au quart de tour
    quart = round(ang / 90) * 90
    tilt = ang - quart
    if quart % 180: w, h = h, w
    if e["alpha"] == 0 and px != PAPIER and min(px) >= 600: genre = "photo"
    elif px == PAPIER: genre = "carte" if w / W >= 0.30 else "etiquette"
    elif px == PINCE: genre = "pince"
    elif e["alpha"] and plein and abs(ang) < 0.01 and min(px) < 800: genre = "ombre"
    elif e["alpha"]: genre = "sticker"
    else: genre = "autre"
    # la partie visible : la forme posée, rognée par le rectangle de découpe
    # (son propre cadre, ou le bord de la page) quand il y en a un
    q = quad(cx, cy, w, h, tilt)
    vw, vh, vcx, vcy = w, h, cx, cy
    bords = []
    if not plein:
        rect = [(k[0], k[1]), (k[0] + k[2], k[1]), (k[0] + k[2], k[1] + k[3]), (k[0], k[1] + k[3])]
        if genre == "sticker":
            q = rect; vw, vh, vcx, vcy = k[2], k[3], k[0] + k[2] / 2, k[1] + k[3] / 2
        else:
            q = couper(q, rect) or q
            xs = [pt[0] for pt in q]; ys = [pt[1] for pt in q]
            vw, vh = min(w, max(xs) - min(xs)), min(h, max(ys) - min(ys))
            vcx, vcy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
        if k[0] <= 1: bords.append("gauche")
        if k[0] + k[2] >= W - 1: bords.append("droite")
        if k[1] <= 1: bords.append("bas")
        if k[1] + k[3] >= H - 1: bords.append("haut")
    vis = couper(q, PAGE)
    elements[e["page"]].append(dict(rang=rang, genre=genre, px=px, w=vw, h=vh, tilt=tilt, cx=vcx, cy=vcy, quad=q, vis=vis, aire=aire(vis), bords=bords))
json.dump({p: [{k: v for k, v in x.items() if k not in ("quad", "vis")} for x in l] for p, l in elements.items()}, open(sys.argv[2], "w"))

mode = sys.argv[3] if len(sys.argv) > 3 else "resume"
if mode == "pages":
    for p in sorted(elements):
        l = [x for x in elements[p] if x["genre"] not in ("ombre", "pince")]
        if not l: continue
        print(f"p{p:02d} : " + " | ".join(f"{x['genre']} {x['w']/W*100:.0f}×{x['h']/H*100:.0f}% {x['tilt']:+.0f}° @({x['cx']/W*100:.0f},{100-x['cy']/H*100:.0f})" + ("" if not x['bords'] else " coupé:" + "+".join(x['bords'])) for x in l))
    sys.exit()

photos = [x | {"page": p} for p, l in elements.items() for x in l if x["genre"] == "photo" and 4 <= p <= 49]
print(f"=== PHOTOS : {len(photos)} sur les pages intérieures ===")
par_page = Counter(x["page"] for x in photos)
contenu = [p for p in range(4, 50)]
print("photos par page :", dict(sorted(Counter(par_page.get(p, 0) for p in contenu).items())))
la = sorted(x["w"] / W * 100 for x in photos); ha = sorted(x["h"] / H * 100 for x in photos); ar = sorted(x["aire"] / (W * H) * 100 for x in photos)
med = lambda v: v[len(v) // 2]
print(f"largeur visible : min {la[0]:.0f}%  médiane {med(la):.0f}%  max {la[-1]:.0f}%")
print(f"hauteur visible : min {ha[0]:.0f}%  médiane {med(ha):.0f}%  max {ha[-1]:.0f}%")
print(f"surface de page : min {ar[0]:.0f}%  médiane {med(ar):.0f}%  max {ar[-1]:.0f}%")
print("orientation :", dict(Counter("portrait" if x["h"] > x["w"] * 1.1 else "paysage" if x["w"] > x["h"] * 1.1 else "carré" for x in photos)))
ang = [x["tilt"] for x in photos]
print("angles |θ| :", dict(sorted(Counter(min(12, round(abs(a))) for a in ang).items())), "(12 = 12° et plus)")
print(f"|θ| médian {med(sorted(abs(a) for a in ang)):.1f}°  moyen {sum(abs(a) for a in ang)/len(ang):.1f}°  max {max(abs(a) for a in ang):.1f}°  | droites (<0,5°) : {sum(abs(a) < 0.5 for a in ang)}")
print("sens : horaire", sum(a < -0.5 for a in ang), "| anti-horaire", sum(a > 0.5 for a in ang))
coupees = [x for x in photos if x["bords"]]
print(f"coupées par un bord de page : {len(coupees)} sur {len(photos)} |", dict(Counter(b for x in coupees for b in x["bords"])))
# place sur la page : moitié haute ou basse, côté pli ou côté tranche
haut = sum(x["cy"] > H / 2 for x in photos)
print(f"centre en moitié haute : {haut} | basse : {len(photos) - haut}")
ext = 0
for x in photos:
    gauche = x["cx"] < W / 2
    page_gauche = x["page"] % 2 == 1   # les pages impaires sont à gauche
    ext += (gauche == page_gauche)
print(f"du côté de la tranche (extérieur) : {ext} | du côté du pli : {len(photos) - ext}")

print("\n=== CHEVAUCHEMENTS (part de la photo recouverte par ce qui est posé dessus) ===")
rec = defaultdict(list); dessous = defaultdict(list)
for p, l in elements.items():
    if not 4 <= p <= 49: continue
    ph = [x for x in l if x["genre"] == "photo"]
    for x in ph:
        for y in l:
            if y["rang"] == x["rang"] or y["genre"] in ("ombre", "pince"): continue
            if y["rang"] < x["rang"]:
                inter = aire(couper(x["vis"], y["vis"])) if x["vis"] and y["vis"] else 0
                if inter > 0.005 * x["aire"] and y["genre"] != "photo": dessous[y["genre"]].append((inter / max(1, y["aire"]) * 100, p))
                continue
            inter = aire(couper(x["vis"], y["vis"])) if x["vis"] and y["vis"] else 0
            if inter > 0.005 * x["aire"]: rec[y["genre"]].append((inter / x["aire"] * 100, p))
for g, v in rec.items():
    s = sorted(a for a, _ in v)
    print(f"  par {g:<9} : {len(v):>2} cas, recouvrement min {s[0]:.0f}%  médian {med(s):.0f}%  max {s[-1]:.0f}%   pages {sorted(set(p for _, p in v))}")
for g, v in dessous.items():
    s = sorted(a for a, _ in v)
    print(f"  photo posée SUR {g:<9} : {len(v):>2} cas, part de l'élément recouverte médiane {med(s):.0f}% max {s[-1]:.0f}%   pages {sorted(set(p for _, p in v))}")
deux = [p for p, n in par_page.items() if n >= 2]
print("pages à 2 photos et plus :", sorted(deux))

print("\n=== CARTES (fun fact, infos…) ===")
cartes = [x | {"page": p} for p, l in elements.items() for x in l if x["genre"] == "carte" and 4 <= p <= 49]
ac = sorted(abs(x["tilt"]) for x in cartes)
print(f"{len(cartes)} cartes | largeur {min(x['w'] for x in cartes)/W*100:.0f}–{max(x['w'] for x in cartes)/W*100:.0f}% | |θ| min {ac[0]:.1f}° médian {med(ac):.1f}° max {ac[-1]:.1f}° | droites : {sum(a < 0.5 for a in ac)}")
print("cartes par page :", dict(sorted(Counter(Counter(x["page"] for x in cartes).get(p, 0) for p in contenu).items())))
print("sens : horaire", sum(x["tilt"] < -0.5 for x in cartes), "| anti-horaire", sum(x["tilt"] > 0.5 for x in cartes))

print("\n=== STICKERS ===")
st = [x | {"page": p} for p, l in elements.items() for x in l if x["genre"] == "sticker" and 4 <= p <= 49]
print(f"{len(st)} stickers | par page :", dict(sorted(Counter(Counter(x["page"] for x in st).get(p, 0) for p in contenu).items())))
sw = sorted(x["w"] / W * 100 for x in st)
print(f"encombrement en largeur : min {sw[0]:.0f}%  médiane {med(sw):.0f}%  max {sw[-1]:.0f}%")
et = [x for p, l in elements.items() for x in l if x["genre"] == "etiquette" and 4 <= p <= 49]
ea = sorted(abs(x["tilt"]) for x in et)
print(f"\n=== ÉTIQUETTES : {len(et)} | largeur {min(x['w'] for x in et)/W*100:.0f}–{max(x['w'] for x in et)/W*100:.0f}% | |θ| médian {med(ea):.1f}° max {ea[-1]:.1f}°")
