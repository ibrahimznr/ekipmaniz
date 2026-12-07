// Firma adı karşılaştırma yardımcıları.
// Backend'deki services/firma_names.py::normalize_firma ile aynı kuralı izler:
// Türkçe büyük/küçük harf + aksan duyarsız, fazla boşluklar tek boşluk.

const TR_MAP = {
  ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u',
  â: 'a', î: 'i', û: 'u',
};

export function normalizeFirma(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // birleşik aksan işaretleri (i̇ vb.)
    .replace(/[çğıöşüâîû]/g, (ch) => TR_MAP[ch] || ch)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

// Yeni girilen ada benzeyen mevcut firmaları döndürür (ör. "Dora Yapı" ~ "DORA YAPI", "Dora Yapi A.Ş.").
export function findSimilarFirmalar(input, firmalar) {
  const n = normalizeFirma(input);
  if (n.length < 2) return [];
  return firmalar.filter((f) => {
    const m = normalizeFirma(f);
    if (!m) return false;
    if (m === n) return true;
    if (m.length >= 4 && n.length >= 4 && (m.includes(n) || n.includes(m))) return true;
    const tolerance = Math.max(1, Math.floor(Math.min(m.length, n.length) / 6));
    return levenshtein(m, n) <= tolerance;
  });
}
