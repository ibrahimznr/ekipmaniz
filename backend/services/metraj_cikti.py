"""Metraj proje özeti, Excel / PDF çıktısı ve Excel'den geri yükleme (okuma tarafı).

Toplam (bir kalem için) = geçerli miktar × (1 + fire oranı) × blok adedi
  · fire oranı kalemde yüzde olarak saklanır (10 → %10)
  · ölçülemez kalemin geçerli miktarı yoksa toplama 0 katar; satır ayrıca işaretlenir

Excel formüllüdür: blok sayfalarında Geçerli / Fire dahil / Toplam, Özet'te SUMIF ile blok sayfalarına bağlı
blok başı, blok adedi ve genel toplam hücreleri. Kullanıcı Excel'de bir miktarı ya da blok adedini değiştirince
toplamlar Excel tarafından yeniden hesaplanır.

Geri yükleme: blok sayfalarındaki gizli "Kalem ID" sütunu satırı kaleme bağlar; yalnızca "Düzeltilmiş" sütunu
okunur, "Proje" sütunundaki değişiklikler yok sayılıp uyarı olarak döner.
"""
import io
import math
import os
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from services.metraj_cap import cap_inc, cap_sira_anahtari

OLCULEMEZ_NOTU = "Projede sembolik çizim, imalat ölçüsü esas alınmalı"
BASLIK_SATIRI = 6          # blok sayfalarında sütun başlıklarının satırı
BLOK_ADEDI_HUCRESI = "B3"  # blok sayfasında blok adedinin yazıldığı hücre
_TR = timezone(timedelta(hours=3))


# ------------------------------------------------------------------ ortak

def tarih_tr(iso: Optional[str], saat: bool = True) -> str:
    if not iso:
        return ""
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d.astimezone(_TR).strftime("%d.%m.%Y %H:%M" if saat else "%d.%m.%Y")
    except ValueError:
        return str(iso)[:16]


def sayi_yaz(v, ondalik: int = 2) -> str:
    if v is None:
        return "—"
    s = f"{v:,.{ondalik}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if "," in s:
        s = s.rstrip("0").rstrip(",")
    return s


def blok_etiketi(liste: dict) -> str:
    return (liste.get("blok_tipi") or "").strip() or (liste.get("baslik") or "Blok")


def _dogal(metin: str):
    import re
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", metin or "")]


def listeleri_sirala(listeler: List[dict]) -> List[dict]:
    return sorted(listeler, key=lambda l: (_dogal(blok_etiketi(l)), l.get("olusturma_tarihi") or ""))


def _fire_carpani(kalem: dict) -> float:
    f = kalem.get("fire_orani")
    return 1 + (f if isinstance(f, (int, float)) and not isinstance(f, bool) else 0.0) / 100.0


def kalem_toplami(kalem: dict, blok_adedi: int) -> Optional[float]:
    g = kalem.get("gecerli_miktar")
    if g is None:
        return None
    return g * _fire_carpani(kalem) * (blok_adedi or 1)


def son_duzeltmeler(gecmis: List[dict]) -> Dict[str, dict]:
    """kalem_id → duzeltilmis_miktar alanına yazılmış en son geçmiş kaydı."""
    out: Dict[str, dict] = {}
    for g in sorted(gecmis, key=lambda x: x.get("tarih") or ""):
        if g.get("kalem_id") and g.get("alan") == "duzeltilmis_miktar":
            out[g["kalem_id"]] = g
    return out


def duzeltme_notu(kalem: dict, kayit: Optional[dict]) -> str:
    p = sayi_yaz(kalem.get("proje_miktari"), 3) if kalem.get("proje_miktari") is not None else "yok"
    d = sayi_yaz(kalem.get("duzeltilmis_miktar"), 3)
    if not kayit:
        return f"Proje: {p} → Düzeltilmiş: {d}"
    return (f"Proje: {p} → Düzeltilmiş: {d}, Sebep: {kayit.get('sebep') or '-'}, "
            f"{kayit.get('kullanici_adi') or '-'}, {tarih_tr(kayit.get('tarih'))}")


# ------------------------------------------------------------------ özet

def ozet_hesapla(listeler: List[dict], kalemler: List[dict]) -> dict:
    """Bütün blok tiplerini malzeme + çap + birim satırlarında birleştirir.

    Dönen satır: {malzeme, cap, birim, cap_inc, olculemez_sayisi, bloklar: {liste_id: {blok_basi, blok_adedi,
    toplam, olculemez_sayisi}}, genel_toplam}. Satırlar malzemeye, sonra çapa (büyükten küçüğe) göre sıralanır.
    """
    listeler = listeleri_sirala(listeler)
    adet = {l["id"]: int(l.get("blok_adedi") or 1) for l in listeler}
    satirlar: Dict[Tuple[str, str, str], dict] = {}
    for k in kalemler:
        if k.get("liste_id") not in adet:
            continue
        anahtar = ((k.get("malzeme") or "").strip(), k.get("cap") or "", k.get("birim") or "")
        s = satirlar.setdefault(anahtar, {
            "malzeme": anahtar[0], "cap": anahtar[1], "birim": anahtar[2], "cap_inc": cap_inc(anahtar[1]),
            "olculemez_sayisi": 0, "bloklar": {},
        })
        b = s["bloklar"].setdefault(k["liste_id"], {"blok_basi": 0.0, "blok_adedi": adet[k["liste_id"]],
                                                     "toplam": 0.0, "olculemez_sayisi": 0})
        if k.get("guven") == "ölçülemez":
            s["olculemez_sayisi"] += 1
            b["olculemez_sayisi"] += 1
        g = k.get("gecerli_miktar")
        if g is not None:
            b["blok_basi"] += g * _fire_carpani(k)
    out = []
    for s in satirlar.values():
        genel = 0.0
        for b in s["bloklar"].values():
            b["toplam"] = round(b["blok_basi"] * b["blok_adedi"], 3)
            b["blok_basi"] = round(b["blok_basi"], 3)
            genel += b["toplam"]
        s["genel_toplam"] = round(genel, 3)
        out.append(s)
    out.sort(key=lambda s: (s["malzeme"].casefold(), cap_sira_anahtari(s["cap"]), s["birim"]))
    bloklar = [{
        "liste_id": l["id"], "blok_tipi": l.get("blok_tipi") or "", "etiket": blok_etiketi(l),
        "baslik": l.get("baslik") or "", "blok_adedi": adet[l["id"]], "durum": l.get("durum"),
        "revizyon": l.get("revizyon", 0),
    } for l in listeler]
    return {"bloklar": bloklar, "satirlar": out}


# ------------------------------------------------------------------ Excel

def _sayfa_adi(ad: str, kullanilan: set) -> str:
    temiz = "".join("_" if c in '[]:*?/\\' else c for c in ad).strip().strip("'")[:28] or "Blok"
    aday, i = temiz, 2
    while aday.casefold() in kullanilan or aday.casefold() == "özet":
        aday = f"{temiz[:26]}_{i}"
        i += 1
    kullanilan.add(aday.casefold())
    return aday


def _ref(sayfa: str) -> str:
    return "'" + sayfa.replace("'", "''") + "'"


def _kriter(metin: str) -> str:
    """SUMIF ölçütünde joker karakterleri (~ * ?) kaçır."""
    return metin.replace("~", "~~").replace("*", "~*").replace("?", "~?")


def excel_olustur(proje_adi: str, sistem: str, listeler: List[dict], kalemler: List[dict], gecmis: List[dict],
                  hazirlayan: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.comments import Comment
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    listeler = listeleri_sirala(listeler)
    son = son_duzeltmeler(gecmis)
    sari = PatternFill("solid", fgColor="FEF08A")
    turuncu = PatternFill("solid", fgColor="FED7AA")
    koyu = PatternFill("solid", fgColor="334155")
    giris = PatternFill("solid", fgColor="E0F2FE")
    ince = Side(style="thin", color="CBD5E1")
    kenar = Border(left=ince, right=ince, top=ince, bottom=ince)
    beyaz_kalin = Font(bold=True, color="FFFFFF")
    sayi_bicim = "#,##0.00"
    tarih = datetime.now(_TR).strftime("%d.%m.%Y %H:%M")

    wb = Workbook()
    oz = wb.active
    oz.title = "Özet"
    kullanilan: set = set()
    sayfalar: Dict[str, str] = {}

    def baslik_bilgisi(ws, baslik: str, revizyon: str):
        ws["A1"] = baslik
        ws["A1"].font = Font(bold=True, size=13)
        ws["A2"] = (f"Proje: {proje_adi or '-'}   ·   Sistem: {sistem}   ·   Revizyon: {revizyon}   ·   "
                    f"Tarih: {tarih}   ·   Hazırlayan: {hazirlayan or '-'}")

    # ---- blok sayfaları
    basliklar = ["Bölüm", "Malzeme", "Çap", "Birim", "Proje", "Düzeltilmiş", "Geçerli", "Fire %", "Fire dahil",
                 "Toplam", "Güven", "Not", "Anahtar", "Kalem ID"]
    for liste in listeler:
        ad = _sayfa_adi(f"Blok {blok_etiketi(liste)}", kullanilan)
        sayfalar[liste["id"]] = ad
        ws = wb.create_sheet(ad)
        baslik_bilgisi(ws, f"Metraj — {liste.get('baslik') or blok_etiketi(liste)}", f"Rev.{liste.get('revizyon', 0)}")
        ws["A3"] = "Blok adedi"
        ws["A3"].font = Font(bold=True)
        ws[BLOK_ADEDI_HUCRESI] = int(liste.get("blok_adedi") or 1)
        ws[BLOK_ADEDI_HUCRESI].fill = giris
        ws[BLOK_ADEDI_HUCRESI].font = Font(bold=True)
        ws["C3"] = f"Durum: {liste.get('durum')}"
        ws["A4"] = ("Düzeltilmiş sütununa yazdığınız değerler bu dosya geri yüklenerek (önizleme + sebep ile) "
                    "kaydedilebilir. Proje sütunu değiştirilemez; değişiklikleri yok sayılır.")
        ws["A4"].font = Font(italic=True, color="64748B")
        for i, b in enumerate(basliklar, start=1):
            c = ws.cell(row=BASLIK_SATIRI, column=i, value=b)
            c.font, c.fill, c.alignment, c.border = beyaz_kalin, koyu, Alignment(horizontal="center"), kenar
        ws.cell(row=BASLIK_SATIRI, column=10, value="Toplam (× blok)")
        r = BASLIK_SATIRI
        liste_kalemleri = sorted((k for k in kalemler if k.get("liste_id") == liste["id"]),
                                 key=lambda k: k.get("sira") or 0)
        for k in liste_kalemleri:
            r += 1
            olculemez = k.get("guven") == "ölçülemez"
            degerler = [
                k.get("bolum") or "", k.get("malzeme") or "", k.get("cap") or "", k.get("birim") or "",
                k.get("proje_miktari"), k.get("duzeltilmis_miktar"),
                f'=IF(F{r}="",IF(E{r}="","",E{r}),F{r})',
                (k.get("fire_orani") or 0) / 100.0,
                f'=IF(G{r}="","",G{r}*(1+H{r}))',
                f'=IF(I{r}="","",I{r}*${BLOK_ADEDI_HUCRESI[0]}${BLOK_ADEDI_HUCRESI[1:]})',
                k.get("guven") or "", k.get("not") or "",
                f'=B{r}&"|"&C{r}&"|"&D{r}',
                k["id"],
            ]
            for i, v in enumerate(degerler, start=1):
                c = ws.cell(row=r, column=i, value=v)
                c.border = kenar
                if i in (5, 6, 7, 9, 10):
                    c.number_format = sayi_bicim
                if i == 8:
                    c.number_format = "0%"
            if olculemez:
                for i in range(1, 13):
                    ws.cell(row=r, column=i).fill = turuncu
                ws.cell(row=r, column=2).comment = Comment(OLCULEMEZ_NOTU, "Ekipmanİz")
            if k.get("duzeltilmis_miktar") is not None:
                c = ws.cell(row=r, column=6)
                c.fill = sari
                c.comment = Comment(duzeltme_notu(k, son.get(k["id"])), "Ekipmanİz", width=320, height=110)
        ilk, son_satir = BASLIK_SATIRI + 1, max(r, BASLIK_SATIRI + 1)
        r += 1
        ws.cell(row=r, column=9, value="Toplam").font = Font(bold=True)
        t = ws.cell(row=r, column=10, value=f"=SUM(J{ilk}:J{son_satir})")
        t.font, t.number_format = Font(bold=True), sayi_bicim
        for i, gen in enumerate([16, 26, 9, 7, 11, 12, 11, 8, 12, 14, 11, 30, 10, 10], start=1):
            ws.column_dimensions[get_column_letter(i)].width = gen
        ws.column_dimensions["M"].hidden = True
        ws.column_dimensions["N"].hidden = True
        ws.freeze_panes = f"A{BASLIK_SATIRI + 1}"
        ws.auto_filter.ref = f"A{BASLIK_SATIRI}:L{son_satir}"

    # ---- özet sayfası
    ozet = ozet_hesapla(listeler, kalemler)
    revler = ", ".join(f"{blok_etiketi(l)}: Rev.{l.get('revizyon', 0)}" for l in listeler) or "-"
    baslik_bilgisi(oz, f"Metraj Özeti — {proje_adi or '-'} · {sistem}", revler)
    oz["A3"] = ("Blok başı = blok sayfasındaki Fire dahil toplamı (SUMIF). Toplam = Blok başı × Blok adedi. "
                "Blok sayfalarında yapılan değişiklikler buraya otomatik yansır.")
    oz["A3"].font = Font(italic=True, color="64748B")
    ust, alt = 5, 6
    for i, b in enumerate(["Malzeme", "Çap", "Birim"], start=1):
        oz.merge_cells(start_row=ust, start_column=i, end_row=alt, end_column=i)
        c = oz.cell(row=ust, column=i, value=b)
        c.font, c.fill, c.alignment = beyaz_kalin, koyu, Alignment(horizontal="center", vertical="center")
    for j, l in enumerate(listeler):
        s = 4 + j * 3
        oz.merge_cells(start_row=ust, start_column=s, end_row=ust, end_column=s + 2)
        c = oz.cell(row=ust, column=s, value=f"{blok_etiketi(l)}  (Rev.{l.get('revizyon', 0)})")
        c.font, c.fill, c.alignment = beyaz_kalin, koyu, Alignment(horizontal="center")
        for d, ad in enumerate(["Blok başı", "Blok adedi", "Toplam"]):
            c = oz.cell(row=alt, column=s + d, value=ad)
            c.font, c.fill, c.alignment = beyaz_kalin, PatternFill("solid", fgColor="475569"), Alignment(horizontal="center")
    gt_sutun = 4 + len(listeler) * 3
    anahtar_sutun = gt_sutun + 1
    oz.merge_cells(start_row=ust, start_column=gt_sutun, end_row=alt, end_column=gt_sutun)
    c = oz.cell(row=ust, column=gt_sutun, value="GENEL TOPLAM")
    c.font, c.fill, c.alignment = beyaz_kalin, PatternFill("solid", fgColor="0F172A"), Alignment(horizontal="center", vertical="center")
    oz.cell(row=ust, column=anahtar_sutun, value="Anahtar")
    gt_harf = get_column_letter(gt_sutun)
    an_harf = get_column_letter(anahtar_sutun)
    r = alt
    for s in ozet["satirlar"]:
        r += 1
        oz.cell(row=r, column=1, value=s["malzeme"])
        oz.cell(row=r, column=2, value=s["cap"])
        oz.cell(row=r, column=3, value=s["birim"])
        oz.cell(row=r, column=anahtar_sutun, value=_kriter(f"{s['malzeme']}|{s['cap']}|{s['birim']}"))
        toplamlar = []
        for j, l in enumerate(listeler):
            sutun = 4 + j * 3
            ref = _ref(sayfalar[l["id"]])
            bb, ba, tp = (get_column_letter(sutun + d) for d in range(3))
            oz.cell(row=r, column=sutun, value=f"=SUMIF({ref}!$M:$M,${an_harf}{r},{ref}!$I:$I)").number_format = sayi_bicim
            oz.cell(row=r, column=sutun + 1, value=f"={ref}!${BLOK_ADEDI_HUCRESI[0]}${BLOK_ADEDI_HUCRESI[1:]}")
            oz.cell(row=r, column=sutun + 2, value=f"={bb}{r}*{ba}{r}").number_format = sayi_bicim
            toplamlar.append(f"{tp}{r}")
        g = oz.cell(row=r, column=gt_sutun, value=f"=SUM({','.join(toplamlar)})" if toplamlar else 0)
        g.number_format, g.font = sayi_bicim, Font(bold=True)
        for i in range(1, gt_sutun + 1):
            oz.cell(row=r, column=i).border = kenar
        if s["olculemez_sayisi"]:
            oz.cell(row=r, column=1, value=f"⚠ {s['malzeme']}").fill = turuncu
            oz.cell(row=r, column=1).comment = Comment(
                f"{s['olculemez_sayisi']} ölçülemez kalem: {OLCULEMEZ_NOTU}", "Ekipmanİz", width=300, height=80)
    oz.column_dimensions["A"].width = 30
    oz.column_dimensions["B"].width = 9
    oz.column_dimensions["C"].width = 7
    for i in range(4, gt_sutun):
        oz.column_dimensions[get_column_letter(i)].width = 11
    oz.column_dimensions[gt_harf].width = 15
    oz.column_dimensions[an_harf].hidden = True
    oz.freeze_panes = f"D{alt + 1}"
    if ozet["satirlar"]:
        r += 2
        oz.cell(row=r, column=1, value="⚠ işaretli satırlarda ölçülemez kalem var: " + OLCULEMEZ_NOTU).font = Font(italic=True)

    wb.calculation.fullCalcOnLoad = True
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ Excel'den okuma

def _sayi_oku(v):
    """Hücre değeri → (sayı | None, hata metni | None). Boş hücre = düzeltme yok."""
    if v is None:
        return None, None
    if isinstance(v, bool):
        return None, "Geçersiz değer"
    if isinstance(v, (int, float)):
        if math.isnan(v) or v < 0:
            return None, "Miktar 0 veya daha büyük olmalı"
        return float(v), None
    s = str(v).strip()
    if not s:
        return None, None
    if s.startswith("="):
        return None, "Formül yerine sayı yazın"
    s = s.replace(" ", "")
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        f = float(s)
    except ValueError:
        return None, f"Sayı değil: {str(v)[:30]}"
    if f < 0:
        return None, "Miktar 0 veya daha büyük olmalı"
    return f, None


def excel_oku(icerik: bytes) -> List[dict]:
    """Blok sayfalarındaki kalem satırları: [{sayfa, satir, kalem_id, proje, duzeltilmis, hata}]."""
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(icerik), data_only=False, read_only=True)
    satirlar = []
    for ws in wb.worksheets:
        sutun: Dict[str, int] = {}
        baslik_satiri = None
        for r_i, satir in enumerate(ws.iter_rows(min_row=1, max_row=15, values_only=True), start=1):
            adlar = [str(v).strip() if v is not None else "" for v in satir]
            if "Kalem ID" in adlar and "Düzeltilmiş" in adlar:
                sutun = {ad: i for i, ad in enumerate(adlar) if ad}
                baslik_satiri = r_i
                break
        if baslik_satiri is None:
            continue
        for r_i, satir in enumerate(ws.iter_rows(min_row=baslik_satiri + 1, values_only=True), start=baslik_satiri + 1):
            def al(ad):
                i = sutun.get(ad)
                return satir[i] if i is not None and i < len(satir) else None
            kid = al("Kalem ID")
            if not kid or not isinstance(kid, str):
                continue
            duz, hata = _sayi_oku(al("Düzeltilmiş"))
            proje, _ = _sayi_oku(al("Proje"))
            satirlar.append({"sayfa": ws.title, "satir": r_i, "kalem_id": kid.strip(), "proje": proje,
                             "duzeltilmis": duz, "hata": hata})
    wb.close()
    return satirlar


def farklari_bul(satirlar: List[dict], kalemler: Dict[str, dict], listeler: Dict[str, dict]) -> dict:
    """Excel satırlarını veritabanıyla karşılaştırır; yalnızca Düzeltilmiş farkları değişiklik sayılır."""
    degisiklikler, uyarilar, hatalar = [], [], []
    gorulen = set()
    for s in satirlar:
        yer = f"{s['sayfa']} satır {s['satir']}"
        k = kalemler.get(s["kalem_id"])
        if not k:
            uyarilar.append(f"{yer}: kalem bulunamadı ya da erişiminiz yok; atlandı")
            continue
        if s["kalem_id"] in gorulen:
            uyarilar.append(f"{yer}: aynı kalem dosyada birden çok kez var; ilki kullanıldı")
            continue
        gorulen.add(s["kalem_id"])
        etiket = f"{k.get('malzeme')} {k.get('cap') or ''}".strip()
        pm = k.get("proje_miktari")
        if (s["proje"] is None) != (pm is None) or (pm is not None and abs(s["proje"] - pm) > 1e-6):
            uyarilar.append(f"{yer} ({etiket}): Proje miktarı değiştirilmiş "
                            f"({sayi_yaz(pm, 3) if pm is not None else 'boş'} → "
                            f"{sayi_yaz(s['proje'], 3) if s['proje'] is not None else 'boş'}); proje miktarı "
                            "değiştirilemez, bu değişiklik yok sayıldı")
        if s["hata"]:
            hatalar.append(f"{yer} ({etiket}): {s['hata']}")
            continue
        eski = k.get("duzeltilmis_miktar")
        yeni = round(s["duzeltilmis"], 6) if s["duzeltilmis"] is not None else None
        if (eski is None and yeni is None) or (eski is not None and yeni is not None and abs(eski - yeni) < 1e-6):
            continue
        liste = listeler.get(k.get("liste_id")) or {}
        degisiklikler.append({
            "kalem_id": k["id"], "liste_id": k.get("liste_id"), "blok": blok_etiketi(liste) if liste else "",
            "liste_durum": liste.get("durum"), "sayfa": s["sayfa"], "satir": s["satir"],
            "bolum": k.get("bolum") or "", "malzeme": k.get("malzeme") or "", "cap": k.get("cap") or "",
            "birim": k.get("birim") or "", "proje_miktari": pm, "eski": eski, "yeni": yeni,
            "guncelleme_tarihi": k.get("guncelleme_tarihi"),
        })
    return {"degisiklikler": degisiklikler, "uyarilar": uyarilar, "hatalar": hatalar}


# ------------------------------------------------------------------ PDF

def _pdf_font() -> str:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    if "MetrajSans" in pdfmetrics.getRegisteredFontNames():
        return "MetrajSans"
    kok = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    adaylar = [
        os.path.join(kok, "frontend", "public", "fonts", "LiberationSans.ttf"),
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]
    for yol in adaylar:
        if os.path.exists(yol):
            try:
                pdfmetrics.registerFont(TTFont("MetrajSans", yol))
                return "MetrajSans"
            except Exception:  # noqa: BLE001 — bozuk font dosyası: sıradakini dene
                continue
    return "Helvetica"


def pdf_olustur(proje_adi: str, sistem: str, listeler: List[dict], kalemler: List[dict], gecmis: List[dict],
                hazirlayan: str) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font = _pdf_font()
    listeler = listeleri_sirala(listeler)
    ozet = ozet_hesapla(listeler, kalemler)
    adlar = {l["id"]: blok_etiketi(l) for l in listeler}
    tarih = datetime.now(_TR).strftime("%d.%m.%Y %H:%M")
    st_b = ParagraphStyle("b", fontName=font, fontSize=14, leading=17, spaceAfter=4)
    st_a = ParagraphStyle("a", fontName=font, fontSize=11, leading=14, spaceBefore=6, spaceAfter=4, keepWithNext=1)
    st_n = ParagraphStyle("n", fontName=font, fontSize=8, leading=10, textColor=colors.HexColor("#475569"))
    st_h = ParagraphStyle("h", fontName=font, fontSize=7, leading=8.5)
    genislik = A4[0] - 24 * mm

    def tablo(veri, gen, sag_sutunlar, boyalar=()):
        t = Table(veri, colWidths=gen, repeatRows=1)
        stil = [
            ("FONTNAME", (0, 0), (-1, -1), font), ("FONTSIZE", (0, 0), (-1, -1), 7),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#334155")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#CBD5E1")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ]
        for s in sag_sutunlar:
            stil.append(("ALIGN", (s, 1), (s, -1), "RIGHT"))
        stil.extend(boyalar)
        t.setStyle(TableStyle(stil))
        return t

    hikaye = [
        Paragraph(f"Metraj Özeti — {proje_adi or '-'} · {sistem}", st_b),
        Paragraph(f"Tarih: {tarih} · Hazırlayan: {hazirlayan or '-'} · Revizyonlar: "
                  + (", ".join(f"{adlar[l['id']]} Rev.{l.get('revizyon', 0)} ({l.get('durum')})" for l in listeler) or "-"),
                  st_n),
        Paragraph("Toplam = Geçerli miktar × (1 + Fire) × Blok adedi. Bu hesaplar plandan / manuel girişten "
                  "çıkarılmıştır; imalat için onaylı pafta esastır.", st_n),
        Spacer(1, 4 * mm),
    ]
    # özet tablo
    n = len(listeler)
    bas = ["Malzeme", "Çap", "Birim"] + [f"{adlar[l['id']]}\n×{l.get('blok_adedi') or 1}" for l in listeler] + ["GENEL\nTOPLAM"]
    veri = [bas]
    boya = []
    for i, s in enumerate(ozet["satirlar"], start=1):
        ad = ("(!) " if s["olculemez_sayisi"] else "") + s["malzeme"]
        veri.append([Paragraph(ad, st_h), s["cap"], s["birim"]]
                    + [sayi_yaz(s["bloklar"][l["id"]]["toplam"]) if l["id"] in s["bloklar"] else "" for l in listeler]
                    + [sayi_yaz(s["genel_toplam"])])
        if s["olculemez_sayisi"]:
            boya.append(("BACKGROUND", (0, i), (0, i), colors.HexColor("#FED7AA")))
    sabit = 52 * mm + 14 * mm + 10 * mm
    kalan = max(genislik - sabit, 30 * mm)
    blok_g = kalan / (n + 1.3) if n else kalan
    gen = [52 * mm, 14 * mm, 10 * mm] + [blok_g] * n + [kalan - blok_g * n]
    if len(veri) > 1:
        hikaye.append(tablo(veri, gen, list(range(3, 4 + n)),
                            boya + [("FONTNAME", (-1, 0), (-1, -1), font),
                                    ("BACKGROUND", (-1, 1), (-1, -1), colors.HexColor("#F1F5F9"))]))
        if any(s["olculemez_sayisi"] for s in ozet["satirlar"]):
            hikaye.append(Paragraph(f"(!) Ölçülemez kalem içeren satır: {OLCULEMEZ_NOTU}.", st_n))
    else:
        hikaye.append(Paragraph("Bu proje ve sistem için kalem yok.", st_n))

    # blok tabloları
    for l in listeler:
        hikaye.append(Spacer(1, 3 * mm))
        hikaye.append(Paragraph(f"Blok {adlar[l['id']]} — {l.get('baslik') or ''} · ×{l.get('blok_adedi') or 1} · "
                                f"Rev.{l.get('revizyon', 0)} · {l.get('durum')}", st_a))
        bas = ["Bölüm", "Malzeme", "Çap", "Birim", "Proje", "Düzelt.", "Geçerli", "Fire", "Fire dahil", "Toplam"]
        veri, boya = [bas], []
        lk = sorted((k for k in kalemler if k.get("liste_id") == l["id"]), key=lambda k: k.get("sira") or 0)
        for i, k in enumerate(lk, start=1):
            g = k.get("gecerli_miktar")
            fd = g * _fire_carpani(k) if g is not None else None
            veri.append([Paragraph(k.get("bolum") or "", st_h), Paragraph(k.get("malzeme") or "", st_h),
                         k.get("cap") or "", k.get("birim") or "", sayi_yaz(k.get("proje_miktari")),
                         sayi_yaz(k.get("duzeltilmis_miktar")) if k.get("duzeltilmis_miktar") is not None else "",
                         sayi_yaz(g), f"%{sayi_yaz(k.get('fire_orani') or 0)}", sayi_yaz(fd),
                         sayi_yaz(kalem_toplami(k, l.get("blok_adedi") or 1))])
            if k.get("guven") == "ölçülemez":
                boya.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#FED7AA")))
            elif k.get("duzeltilmis_miktar") is not None:
                boya.append(("BACKGROUND", (5, i), (5, i), colors.HexColor("#FEF08A")))
        if len(veri) == 1:
            hikaye.append(Paragraph("Kalem yok.", st_n))
            continue
        gen = [g * mm for g in (24, 42, 13, 10, 15, 15, 15, 10, 17, 25)]
        hikaye.append(tablo(veri, gen, [4, 5, 6, 7, 8, 9], boya))

    # ek: düzeltme listesi
    kalem_ad = {k["id"]: k for k in kalemler}
    kayitlar = sorted((g for g in gecmis if g.get("liste_id") in adlar), key=lambda g: g.get("tarih") or "")
    hikaye.append(PageBreak())
    hikaye.append(Paragraph("Ek — Düzeltme listesi", st_b))
    if not kayitlar:
        hikaye.append(Paragraph("Düzeltme yok.", st_n))
    else:
        veri = [["Kalem", "Alan", "Eski", "Yeni", "Sebep", "Kim", "Tarih"]]
        for g in kayitlar:
            k = kalem_ad.get(g.get("kalem_id"))
            blok = adlar.get(g.get("liste_id"), "")
            kalem = f"{blok} · {k.get('malzeme')} {k.get('cap') or ''}" if k else f"{blok} · (liste)"
            alan = {"duzeltilmis_miktar": "Miktar", "blok_adedi": "Blok adedi"}.get(g.get("alan"), g.get("alan"))
            if g.get("geri_alinan_id"):
                alan += " (geri alma)"

            def d(v):
                return "—" if v is None or v == "" else (sayi_yaz(v, 3) if isinstance(v, (int, float)) else str(v))
            veri.append([Paragraph(kalem, st_h), Paragraph(alan, st_h), d(g.get("eski_deger")), d(g.get("yeni_deger")),
                         Paragraph(g.get("sebep") or "", st_h), Paragraph(g.get("kullanici_adi") or "", st_h),
                         tarih_tr(g.get("tarih"))])
        gen = [g * mm for g in (40, 20, 14, 14, 48, 23, 27)]
        hikaye.append(tablo(veri, gen, [2, 3]))

    def sayfa_no(canvas, doc):
        canvas.saveState()
        canvas.setFont(font, 7)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(12 * mm, 8 * mm, f"Ekipmanİz · {proje_adi or ''} · {sistem}")
        canvas.drawRightString(A4[0] - 12 * mm, 8 * mm, f"Sayfa {doc.page}")
        canvas.restoreState()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm,
                            bottomMargin=14 * mm, title=f"Metraj Özeti {proje_adi} {sistem}")
    doc.build(hikaye, onFirstPage=sayfa_no, onLaterPages=sayfa_no)
    return buf.getvalue()
