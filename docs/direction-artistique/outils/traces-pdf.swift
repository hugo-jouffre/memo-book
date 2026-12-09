import Foundation
import CoreGraphics

// Relève, page par page, chaque tracé **tracé au trait** (opérateurs S, s, B…) :
// ses points (les courbes de Bézier échantillonnées), son épaisseur, son
// pointillé et sa couleur. Le fil du carnet est un trait pointillé.
struct Etat { var ctm = CGAffineTransform.identity; var epaisseur: CGFloat = 1; var tirets: [CGFloat] = []; var couleur: [CGFloat] = []; var fond: [CGFloat] = [] }
final class Ctx {
  var e = Etat()
  var pile: [Etat] = []
  var sousChemins: [[CGPoint]] = []
  var courant: [CGPoint] = []
  var dernier = CGPoint.zero
  var page = 0
  var sorties: [[String: Any]] = []
  var profondeur = 0
}
func num(_ s: CGPDFScannerRef) -> CGFloat { var v: CGPDFReal = 0; CGPDFScannerPopNumber(s, &v); return v }
func ctxDe(_ info: UnsafeMutableRawPointer?) -> Ctx { Unmanaged<Ctx>.fromOpaque(info!).takeUnretainedValue() }
func bezier(_ c: Ctx, _ p1: CGPoint, _ p2: CGPoint, _ p3: CGPoint) {
  let p0 = c.dernier
  for i in 1...12 {
    let t = CGFloat(i) / 12, u = 1 - t
    let x = u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x
    let y = u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y
    c.courant.append(CGPoint(x: x, y: y).applying(c.e.ctm))
  }
  c.dernier = p3
}
let table = CGPDFOperatorTableCreate()!
CGPDFOperatorTableSetCallback(table, "q") { _, info in let c = ctxDe(info); c.pile.append(c.e) }
CGPDFOperatorTableSetCallback(table, "Q") { _, info in let c = ctxDe(info); if let e = c.pile.popLast() { c.e = e } }
CGPDFOperatorTableSetCallback(table, "cm") { s, info in
  let c = ctxDe(info); let f = num(s), e = num(s), d = num(s), cc = num(s), b = num(s), a = num(s)
  c.e.ctm = CGAffineTransform(a: a, b: b, c: cc, d: d, tx: e, ty: f).concatenating(c.e.ctm)
}
CGPDFOperatorTableSetCallback(table, "w") { s, info in ctxDe(info).e.epaisseur = num(s) }
CGPDFOperatorTableSetCallback(table, "d") { s, info in
  let c = ctxDe(info); _ = num(s)
  var tab: CGPDFArrayRef? = nil
  var tirets: [CGFloat] = []
  if CGPDFScannerPopArray(s, &tab), let tab { for i in 0..<CGPDFArrayGetCount(tab) { var v: CGPDFReal = 0; CGPDFArrayGetNumber(tab, i, &v); tirets.append(v) } }
  c.e.tirets = tirets
}
for (op, n) in [("RG", 3), ("G", 1), ("K", 4)] {
  CGPDFOperatorTableSetCallback(table, op) { s, info in
    let c = ctxDe(info); var v: [CGFloat] = []
    var x: CGPDFReal = 0
    while CGPDFScannerPopNumber(s, &x) { v.insert(x, at: 0) }
    c.e.couleur = v
  }
  _ = n
}
for op in ["rg", "g", "k", "sc", "scn"] {
  CGPDFOperatorTableSetCallback(table, op) { s, info in
    let c = ctxDe(info); var v: [CGFloat] = []
    var x: CGPDFReal = 0
    while CGPDFScannerPopNumber(s, &x) { v.insert(x, at: 0) }
    if !v.isEmpty { c.e.fond = v }
  }
}
func remplir(_ info: UnsafeMutableRawPointer?) {
  let c = ctxDe(info)
  if c.courant.count > 1 { c.sousChemins.append(c.courant) }
  for sc in c.sousChemins where sc.count > 2 {
    let xs = sc.map { $0.x }, ys = sc.map { $0.y }
    c.sorties.append(["page": c.page, "rempli": true, "couleur": c.e.fond, "n": sc.count,
                      "boite": [xs.min()!, ys.min()!, xs.max()! - xs.min()!, ys.max()! - ys.min()!].map { ($0 * 10).rounded() / 10 }])
  }
  vider(c)
}
for op in ["SC", "SCN"] {
  CGPDFOperatorTableSetCallback(table, op) { s, info in
    let c = ctxDe(info); var v: [CGFloat] = []
    var x: CGPDFReal = 0
    while CGPDFScannerPopNumber(s, &x) { v.insert(x, at: 0) }
    if !v.isEmpty { c.e.couleur = v }
  }
}
CGPDFOperatorTableSetCallback(table, "m") { s, info in
  let c = ctxDe(info); let y = num(s), x = num(s)
  if c.courant.count > 1 { c.sousChemins.append(c.courant) }
  c.dernier = CGPoint(x: x, y: y); c.courant = [c.dernier.applying(c.e.ctm)]
}
CGPDFOperatorTableSetCallback(table, "l") { s, info in let c = ctxDe(info); let y = num(s), x = num(s); c.dernier = CGPoint(x: x, y: y); c.courant.append(c.dernier.applying(c.e.ctm)) }
CGPDFOperatorTableSetCallback(table, "c") { s, info in
  let c = ctxDe(info); let y3 = num(s), x3 = num(s), y2 = num(s), x2 = num(s), y1 = num(s), x1 = num(s)
  bezier(c, CGPoint(x: x1, y: y1), CGPoint(x: x2, y: y2), CGPoint(x: x3, y: y3))
}
CGPDFOperatorTableSetCallback(table, "v") { s, info in
  let c = ctxDe(info); let y3 = num(s), x3 = num(s), y2 = num(s), x2 = num(s)
  bezier(c, c.dernier, CGPoint(x: x2, y: y2), CGPoint(x: x3, y: y3))
}
CGPDFOperatorTableSetCallback(table, "y") { s, info in
  let c = ctxDe(info); let y3 = num(s), x3 = num(s), y1 = num(s), x1 = num(s)
  bezier(c, CGPoint(x: x1, y: y1), CGPoint(x: x3, y: y3), CGPoint(x: x3, y: y3))
}
CGPDFOperatorTableSetCallback(table, "re") { s, info in
  let c = ctxDe(info); let h = num(s), w = num(s), y = num(s), x = num(s)
  if c.courant.count > 1 { c.sousChemins.append(c.courant) }
  c.courant = [CGPoint(x: x, y: y), CGPoint(x: x + w, y: y), CGPoint(x: x + w, y: y + h), CGPoint(x: x, y: y + h), CGPoint(x: x, y: y)].map { $0.applying(c.e.ctm) }
}
func vider(_ c: Ctx) { c.sousChemins = []; c.courant = [] }
func tracer(_ info: UnsafeMutableRawPointer?) {
  let c = ctxDe(info)
  if c.courant.count > 1 { c.sousChemins.append(c.courant) }
  let echelle = sqrt(abs(c.e.ctm.a * c.e.ctm.d - c.e.ctm.b * c.e.ctm.c))
  for sc in c.sousChemins where sc.count > 1 {
    var long: CGFloat = 0
    for i in 1..<sc.count { long += hypot(sc[i].x - sc[i-1].x, sc[i].y - sc[i-1].y) }
    c.sorties.append(["page": c.page, "epaisseur": c.e.epaisseur * echelle, "tirets": c.e.tirets.map { $0 * echelle }, "couleur": c.e.couleur,
                      "longueur": long, "points": sc.map { [($0.x * 10).rounded() / 10, ($0.y * 10).rounded() / 10] }])
  }
  vider(c)
}
for op in ["S", "s", "B", "B*", "b", "b*"] { CGPDFOperatorTableSetCallback(table, op) { _, info in tracer(info) } }
for op in ["f", "F", "f*"] { CGPDFOperatorTableSetCallback(table, op) { _, info in remplir(info) } }
CGPDFOperatorTableSetCallback(table, "n") { _, info in vider(ctxDe(info)) }
CGPDFOperatorTableSetCallback(table, "Do") { s, info in
  let c = ctxDe(info)
  var nom: UnsafePointer<Int8>? = nil
  guard CGPDFScannerPopName(s, &nom), let nom else { return }
  let cs = CGPDFScannerGetContentStream(s)
  guard let obj = CGPDFContentStreamGetResource(cs, "XObject", nom) else { return }
  var flux: CGPDFStreamRef? = nil
  guard CGPDFObjectGetValue(obj, .stream, &flux), let flux, let dict = CGPDFStreamGetDictionary(flux) else { return }
  var sous: UnsafePointer<Int8>? = nil
  CGPDFDictionaryGetName(dict, "Subtype", &sous)
  guard sous.map({ String(cString: $0) }) == "Form", c.profondeur < 8 else { return }
  var matrice = CGAffineTransform.identity
  var tab: CGPDFArrayRef? = nil
  if CGPDFDictionaryGetArray(dict, "Matrix", &tab), let tab {
    var v = [CGPDFReal](repeating: 0, count: 6)
    for i in 0..<6 { CGPDFArrayGetNumber(tab, i, &v[i]) }
    matrice = CGAffineTransform(a: v[0], b: v[1], c: v[2], d: v[3], tx: v[4], ty: v[5])
  }
  let garde = (c.e, c.pile, c.sousChemins, c.courant)
  c.e.ctm = matrice.concatenating(c.e.ctm); c.pile = []; vider(c)
  c.profondeur += 1
  var ressources: CGPDFDictionaryRef? = nil
  CGPDFDictionaryGetDictionary(dict, "Resources", &ressources)
  let sousFlux = CGPDFContentStreamCreateWithStream(flux, ressources ?? dict, cs)
  let sc = CGPDFScannerCreate(sousFlux, table, info)
  CGPDFScannerScan(sc)
  CGPDFScannerRelease(sc); CGPDFContentStreamRelease(sousFlux)
  c.profondeur -= 1
  (c.e, c.pile, c.sousChemins, c.courant) = garde
}
let args = CommandLine.arguments
guard let doc = CGPDFDocument(URL(fileURLWithPath: args[1]) as CFURL) else { print("ouverture impossible"); exit(1) }
let ctx = Ctx()
for i in 1...doc.numberOfPages {
  guard let page = doc.page(at: i) else { continue }
  ctx.page = i; ctx.e = Etat(); ctx.pile = []; vider(ctx)
  let cs = CGPDFContentStreamCreateWithPage(page)
  let sc = CGPDFScannerCreate(cs, table, Unmanaged.passUnretained(ctx).toOpaque())
  CGPDFScannerScan(sc)
  CGPDFScannerRelease(sc); CGPDFContentStreamRelease(cs)
}
try JSONSerialization.data(withJSONObject: ctx.sorties).write(to: URL(fileURLWithPath: args[2]))
print("\(ctx.sorties.count) tracés au trait")
