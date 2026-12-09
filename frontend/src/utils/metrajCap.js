/**
 * Metraj kalemi çap yazımının normalizasyonu — backend `services/metraj_cap.py` ile birebir aynı kurallar
 * (çevrimdışı girişte de aynı çap aynı yazılsın). Birini değiştirirken diğerini de değiştirin.
 *   1 1/4"  ·  1¼''  ·  1¼"  ·  1-1/4 inç  →  1¼"      1/2 · ½'' → ½"
 *   dn 50 · DN50 → DN50        ø110 · Ø 110 mm · fi110 → Ø110
 */
const KESIR_KARAKTER = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const KARAKTER_KESIR = Object.fromEntries(Object.entries(KESIR_KARAKTER).map(([k, v]) => [v, k]));
const INC = /(?:"|''|″|“|”|´´|’’|‘‘|(?:^|\s|\d)(?:inç|inch|in))\s*$/i;
const INC_DESEN = /^(?:(\d+)(?:\s+|-|\s*-\s*))?(\d+)\/(\d+)$|^(\d+)$/;

export function normalizeCap(metin) {
  if (metin === null || metin === undefined) return '';
  const s = String(metin).trim().split(/\s+/).filter(Boolean).join(' ');
  if (!s) return '';
  let m = s.match(/^dn\s*(\d+)$/i);
  if (m) return `DN${parseInt(m[1], 10)}`;
  m = s.match(/^(?:ø|Ø|⌀|fi|phi)\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i);
  if (m) {
    let sayi = m[1].replace(',', '.');
    sayi = sayi.includes('.') ? sayi.replace(/0+$/, '').replace(/\.$/, '') : String(parseInt(sayi, 10));
    return `Ø${sayi}`;
  }
  let t = s;
  for (const [k, v] of Object.entries(KESIR_KARAKTER)) t = t.split(k).join(` ${v}`);
  const incVar = INC.test(t);
  if (incVar) {
    t = t.replace(/(?:"|''|″|“|”|´´|’’|‘‘)\s*$/, '').replace(/\s*(?:inç|inch|in)\s*$/i, '');
  }
  t = t.trim().split(/\s+/).filter(Boolean).join(' ');
  m = t.match(INC_DESEN);
  if (m && (incVar || m[2])) {
    if (m[4]) return `${parseInt(m[4], 10)}"`;
    const tam = m[1];
    const pay = parseInt(m[2], 10);
    const payda = parseInt(m[3], 10);
    if (payda === 0) return s;
    const kesir = `${pay}/${payda}`;
    const kesirY = KARAKTER_KESIR[kesir] || `${tam ? ' ' : ''}${kesir}`;
    return `${tam ? parseInt(tam, 10) : ''}${kesirY}"`;
  }
  return s;
}

export default normalizeCap;
