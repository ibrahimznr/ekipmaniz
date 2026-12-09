"""
Faz 5 testleri için örnek sıhhi tesisat DXF'i üretir (TOKİ katman adlarıyla, birim cm).

İki kat planı yan yana: "3. BODRUM KAT PLANI" (x = 0) ve "ZEMİN KAT PLANI" (x = 3000).
Her planda akslar 1–5 (x = 0, 500, …, 2000) ve A–D (y = 0, 400, 800, 1200), balonlar iki uçta.

3. bodrum pis su (beklenen):
  - Ana hat (300,1000)→(1700,1000) Ø100, "Döşemeden" → döşeme altı
  - Dal (700,1000)→(700,700) Ø50 (yazı %%C50, 90° döndürülmüş)
  - (1700,1000)→(1700,300) çap yazısız → dirsekten Ø100 devralır
  - (1700,300)→(2000,300) Ø100 (aynı doğrultu), (2000,300)→(2370,300) bina dışı → R-1 rögarı
  - (1958,572)→(1700,572) Ø50 → süzgeç S: "5 aksının 42 cm solu, B aksının 172 cm yukarısı"
  - Tavandan hat (200,200)→(805,200) "48SB:Ø70"; sonu betonarme perdeye 5 cm → perde çıkışı
  - Süzgeç blokları (15×15, blok içi "0" katmanı) (300,1000), (700,700), (1958,572)
  - Kolon PS-03 (1200,1000), rögar R-1 60×60 (2400,300)
Metraj (m): döşeme altı Ø100 = 14 + 7 + 3 = 24.00; döşeme altı Ø50 = 3 + 2.58 = 5.58;
            tavan altı Ø70 = 6.05; bina dışı Ø100 = 3.70
"""
import ezdxf


def _plan(msp, ox, baslik, borular=True):
    def L(x1, y1, x2, y2, layer):
        msp.add_line((ox + x1, y1), (ox + x2, y2), dxfattribs={"layer": layer})

    def T(x, y, metin, layer, h=12, rot=0):
        msp.add_text(metin, height=h, rotation=rot, dxfattribs={"layer": layer}).set_placement(
            (ox + x, y), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)

    # Akslar
    for i, x in enumerate((0, 500, 1000, 1500, 2000), 1):
        L(x, -100, x, 1300, "AKS-PRHN")
        for y in (-140, 1340):
            msp.add_circle((ox + x, y), 40, dxfattribs={"layer": "AKS-PRHN"})
            T(x, y, str(i), "AKS-PRHN", h=30)
    for ad, y in zip("ABCD", (0, 400, 800, 1200)):
        L(-100, y, 2100, y, "AKS-PRHN")
        for x in (-140, 2140):
            msp.add_circle((ox + x, y), 40, dxfattribs={"layer": "AKS-PRHN"})
            T(x, y, ad, "AKS-PRHN", h=30)

    # Duvarlar (dış: 0..2000 × 0..1200, 20 cm), iç duvar x = 990..1010
    for a, b in (((0, 0), (2000, 0)), ((2000, 0), (2000, 1200)), ((2000, 1200), (0, 1200)), ((0, 1200), (0, 0)),
                 ((20, 20), (1980, 20)), ((1980, 20), (1980, 1180)), ((1980, 1180), (20, 1180)), ((20, 1180), (20, 20)),
                 ((990, 20), (990, 1180)), ((1010, 20), (1010, 1180))):
        L(*a, *b, "DUVAR-PRHN")
    # Betonarme kolonlar (30×30) ve perde (810..830 × 100..300)
    for x in (0, 1000, 2000):
        for y in (0, 1200):
            msp.add_lwpolyline([(ox + x - 15, y - 15), (ox + x + 15, y - 15), (ox + x + 15, y + 15), (ox + x - 15, y + 15)],
                               close=True, dxfattribs={"layer": "BETONARME-PRHN"})
    msp.add_lwpolyline([(ox + 810, 100), (ox + 830, 100), (ox + 830, 300), (ox + 810, 300)], close=True,
                       dxfattribs={"layer": "BETONARME-PRHN"})
    T(500, 600, "ISLAK HACIM", "YAZIMAHALADI-PRHN", h=20)
    T(1500, 600, "DEPO", "YAZIMAHALADI-PRHN", h=20)
    T(1000, -400, baslik, "PAFTA-KAT ADI", h=50)
    if not borular:
        return

    P = "RAST-PIS-BORU"
    L(300, 1000, 1700, 1000, P)
    T(900, 1018, "Ø100", "RAST-PIS-CAP YAZI")
    T(450, 1030, "Döşemeden", P)
    L(700, 1000, 700, 700, P)
    msp.add_text("%%C50", height=12, rotation=90, dxfattribs={"layer": "RAST-PIS-CAP YAZI"}).set_placement(
        (ox + 715, 850), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    L(1700, 1000, 1700, 300, P)
    L(1700, 300, 2000, 300, P)
    L(2000, 300, 2370, 300, P)
    L(1958, 572, 1700, 572, P)
    T(1830, 590, "Ø50", "RAST-PIS-CAP YAZI")
    L(200, 200, 805, 200, P)
    T(500, 218, "48SB:Ø70", "RAST-PIS-CAP YAZI")
    T(300, 240, "Tavandan", P)
    for x, y in ((300, 1000), (700, 700), (1958, 572)):
        msp.add_blockref("SUZGEC15", (ox + x, y), dxfattribs={"layer": "RAST-PIS-PLAN-SÜZGEÇ"})
    msp.add_circle((ox + 1200, 1000), 8, dxfattribs={"layer": "RAST-PIS-KOLON NO"})
    T(1250, 1060, "PS-03", "RAST-PIS-KOLON NO")
    msp.add_lwpolyline([(ox + 2370, 270), (ox + 2430, 270), (ox + 2430, 330), (ox + 2370, 330)], close=True,
                       dxfattribs={"layer": "RAST-PIS-ROGAR"})
    T(2400, 380, "R-1", "RAST-PIS-ROGAR")
    # Diğer tesisatlar (pis su hesabına girmemeli)
    L(100, 1100, 900, 1100, "RAST-TEM-SOĞUKSU BORU")
    L(1900, 1150, 1900, 1050, "RAST-PIS-YAGMUR BORU")
    import math
    msp.add_lwpolyline([(ox + 1900 + 10 * math.cos(math.radians(a)), 1100 + 10 * math.sin(math.radians(a)))
                        for a in range(0, 360, 60)], close=True, dxfattribs={"layer": "RAST-PIS-YAĞMUR KOLON NO"})
    T(1930, 1120, "YK-1", "RAST-PIS-YAĞMUR KOLON NO")


def ornek_dxf_olustur(yol: str, ikinci_planda_boru=True) -> str:
    doc = ezdxf.new("R2013")
    doc.header["$INSUNITS"] = 5  # cm
    blk = doc.blocks.new("SUZGEC15")
    blk.add_lwpolyline([(-7.5, -7.5), (7.5, -7.5), (7.5, 7.5), (-7.5, 7.5)], close=True, dxfattribs={"layer": "0"})
    blk.add_circle((0, 0), 4, dxfattribs={"layer": "0"})
    msp = doc.modelspace()
    _plan(msp, 0, "3. BODRUM KAT PLANI")
    _plan(msp, 3000, "ZEMİN KAT PLANI", borular=ikinci_planda_boru)
    msp.add_line((-500, -600), (5500, -600), dxfattribs={"layer": "DIM-OLCU"})
    doc.saveas(yol)
    return yol


if __name__ == "__main__":
    import sys
    print(ornek_dxf_olustur(sys.argv[1] if len(sys.argv) > 1 else "ornek_sihhi.dxf"))
