import Foundation
import CoreGraphics

// Relève, page par page, chaque image dessinée : sa matrice (donc sa place,
// sa taille et son angle), sa définition, et le rectangle de découpe en cours.
final class Ctx {
  var ctm = CGAffineTransform.identity
  var pile: [(CGAffineTransform, CGRect?)] = []
  var clip: CGRect? = nil
  var chemin: [CGPoint] = []
  var page = 0
  var sorties: [[String: Any]] = []
  var profondeur = 0
}

func num(_ s: CGPDFScannerRef) -> CGFloat { var v: CGPDFReal = 0; CGPDFScannerPopNumber(s, &v); return v }
func ctxDe(_ info: UnsafeMutableRawPointer?) -> Ctx { Unmanaged<Ctx>.fromOpaque(info!).takeUnretainedValue() }

let table = CGPDFOperatorTableCreate()!
CGPDFOperatorTableSetCallback(table, "q") { _, info in let c = ctxDe(info); c.pile.append((c.ctm, c.clip)) }
CGPDFOperatorTableSetCallback(table, "Q") { _, info in let c = ctxDe(info); if let (m, k) = c.pile.popLast() { c.ctm = m; c.clip = k } }
CGPDFOperatorTableSetCallback(table, "cm") { s, info in
  let c = ctxDe(info)
  let f = num(s), e = num(s), d = num(s), cc = num(s), b = num(s), a = num(s)
  c.ctm = CGAffineTransform(a: a, b: b, c: cc, d: d, tx: e, ty: f).concatenating(c.ctm)
}
CGPDFOperatorTableSetCallback(table, "re") { s, info in
  let c = ctxDe(info)
  let h = num(s), w = num(s), y = num(s), x = num(s)
  for p in [CGPoint(x: x, y: y), CGPoint(x: x + w, y: y), CGPoint(x: x + w, y: y + h), CGPoint(x: x, y: y + h)] { c.chemin.append(p.applying(c.ctm)) }
}
CGPDFOperatorTableSetCallback(table, "m") { s, info in let c = ctxDe(info); let y = num(s), x = num(s); c.chemin.append(CGPoint(x: x, y: y).applying(c.ctm)) }
CGPDFOperatorTableSetCallback(table, "l") { s, info in let c = ctxDe(info); let y = num(s), x = num(s); c.chemin.append(CGPoint(x: x, y: y).applying(c.ctm)) }
CGPDFOperatorTableSetCallback(table, "c") { s, info in
  let c = ctxDe(info); let y3 = num(s), x3 = num(s); _ = num(s); _ = num(s); _ = num(s); _ = num(s)
  c.chemin.append(CGPoint(x: x3, y: y3).applying(c.ctm))
}
func decoupe(_ info: UnsafeMutableRawPointer?) {
  let c = ctxDe(info)
  guard !c.chemin.isEmpty else { return }
  let xs = c.chemin.map { $0.x }, ys = c.chemin.map { $0.y }
  let r = CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)
  c.clip = c.clip.map { $0.intersection(r) } ?? r
}
CGPDFOperatorTableSetCallback(table, "W") { _, info in decoupe(info) }
CGPDFOperatorTableSetCallback(table, "W*") { _, info in decoupe(info) }
for op in ["n", "f", "F", "f*", "S", "s", "B", "B*", "b", "b*"] {
  CGPDFOperatorTableSetCallback(table, op) { _, info in ctxDe(info).chemin.removeAll() }
}
CGPDFOperatorTableSetCallback(table, "Do") { s, info in
  let c = ctxDe(info)
  var nom: UnsafePointer<Int8>? = nil
  guard CGPDFScannerPopName(s, &nom), let nom else { return }
  let cs = CGPDFScannerGetContentStream(s)
  guard let obj = CGPDFContentStreamGetResource(cs, "XObject", nom) else {
    return
  }
  var flux: CGPDFStreamRef? = nil
  guard CGPDFObjectGetValue(obj, .stream, &flux), let flux, let dict = CGPDFStreamGetDictionary(flux) else { return }
  var sous: UnsafePointer<Int8>? = nil
  CGPDFDictionaryGetName(dict, "Subtype", &sous)
  let genre = sous.map { String(cString: $0) } ?? ""
  if genre == "Image" {
    var w: CGPDFInteger = 0, h: CGPDFInteger = 0
    CGPDFDictionaryGetInteger(dict, "Width", &w); CGPDFDictionaryGetInteger(dict, "Height", &h)
    var masque: CGPDFObjectRef? = nil
    let alpha = CGPDFDictionaryGetObject(dict, "SMask", &masque)
    let m = c.ctm
    var e: [String: Any] = ["page": c.page, "px": [w, h], "alpha": alpha,
                            "m": [m.a, m.b, m.c, m.d, m.tx, m.ty]]
    if let k = c.clip { e["clip"] = [k.minX, k.minY, k.width, k.height] }
    c.sorties.append(e)
  } else if genre == "Form", c.profondeur < 8 {
    var matrice = CGAffineTransform.identity
    var tab: CGPDFArrayRef? = nil
    if CGPDFDictionaryGetArray(dict, "Matrix", &tab), let tab {
      var v = [CGPDFReal](repeating: 0, count: 6)
      for i in 0..<6 { CGPDFArrayGetNumber(tab, i, &v[i]) }
      matrice = CGAffineTransform(a: v[0], b: v[1], c: v[2], d: v[3], tx: v[4], ty: v[5])
    }
    let garde = (c.ctm, c.clip, c.pile, c.chemin)
    c.ctm = matrice.concatenating(c.ctm)
    c.pile = []; c.chemin = []
    c.profondeur += 1
    // Le second argument est le dictionnaire /Resources du formulaire, pas celui du flux.
    var ressources: CGPDFDictionaryRef? = nil
    CGPDFDictionaryGetDictionary(dict, "Resources", &ressources)
    let sousFlux = CGPDFContentStreamCreateWithStream(flux, ressources ?? dict, cs)
    let sc = CGPDFScannerCreate(sousFlux, table, info)
    CGPDFScannerScan(sc)
    CGPDFScannerRelease(sc); CGPDFContentStreamRelease(sousFlux)
    c.profondeur -= 1
    (c.ctm, c.clip, c.pile, c.chemin) = garde
  }
}

let args = CommandLine.arguments
guard let doc = CGPDFDocument(URL(fileURLWithPath: args[1]) as CFURL) else { print("ouverture impossible"); exit(1) }
let ctx = Ctx()
var pages: [[String: Any]] = []
for i in 1...doc.numberOfPages {
  guard let page = doc.page(at: i) else { continue }
  let boite = page.getBoxRect(.mediaBox)
  pages.append(["page": i, "w": boite.width, "h": boite.height])
  ctx.page = i; ctx.ctm = .identity; ctx.pile = []; ctx.clip = nil; ctx.chemin = []
  let cs = CGPDFContentStreamCreateWithPage(page)
  let sc = CGPDFScannerCreate(cs, table, Unmanaged.passUnretained(ctx).toOpaque())
  CGPDFScannerScan(sc)
  CGPDFScannerRelease(sc); CGPDFContentStreamRelease(cs)
}
let json = try JSONSerialization.data(withJSONObject: ["pages": pages, "images": ctx.sorties])
try json.write(to: URL(fileURLWithPath: args[2]))
print("\(ctx.sorties.count) images relevées sur \(pages.count) pages")
