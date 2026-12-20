// BIST100 endeksi ve hisse hacimleri (TL): Midas. fiyat.js'e dokunmaz.
// Cikti: { bist100: { v, c }, vol: { 's:THYAO': hacimTL, ... } }
// Kontrol icin adresin sonuna ?debug=1 ekle.
const MIDAS = 'https://www.getmidas.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)',
  'Accept-Language': 'tr-TR,tr;q=0.9'
};
const NUM = '(\\d{1,3}(?:\\.\\d{3})*,\\d+)';
const PCT = '(-?\\d+(?:,\\d+)?)';

const toNum = (s) => {
  const n = parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  return isFinite(n) ? n : null;
};
const toText = (h) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, ' ')
   .replace(/<style[\s\S]*?<\/style>/gi, ' ')
   .replace(/<[^>]+>/g, ' ')
   .replace(/&nbsp;/g, ' ')
   .replace(/&amp;/g, '&')
   .replace(/\s+/g, ' ')
   .trim();

async function get(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.text();
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  const dbg = !!req.query.debug;
  const out = { bist100: null, vol: {}, t: Date.now() };
  const pages = [
    MIDAS + '/canli-borsa/xu100-bist-100-hisseleri',
    MIDAS + '/canli-borsa/tum-hisseler'
  ];
  const htmls = await Promise.all(
    pages.map((u) => get(u).catch((e) => { out.err = (out.err || '') + e.message + '; '; return ''; }))
  );

  // BIST100: sayfanin ustundeki seritten, olmazsa "Guncel Fiyat" bolumunden
  const text0 = toText(htmls[0] || '');
  let m = text0.match(new RegExp('BIST100\\s*₺?\\s*' + NUM + '\\s*\\(\\s*%\\s*' + PCT + '\\s*\\)'));
  if (!m) m = text0.match(new RegExp('Güncel Fiyat\\s*₺?\\s*' + NUM + '\\s*Günlük Değişim\\s*₺?\\s*-?[\\d.,]+\\s*\\(\\s*%\\s*' + PCT + '\\s*\\)'));
  if (m) out.bist100 = { v: toNum(m[1]), c: toNum(m[2]) };

  // Hisse hacimleri: tablo satirlari (Hisse, Son, Alis, Satis, Fark, Dusuk, Yuksek, AOF, Hacim TL, Hacim Lot)
  htmls.forEach((h) => {
    (h.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach((tr) => {
      const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(toText);
      if (cells.length >= 9 && /^[A-Z0-9]{3,6}$/.test(cells[0])) {
        const v = toNum(cells[8]);
        if (v > 0) out.vol['s:' + cells[0]] = v;
      }
    });
  });

  if (dbg) {
    out.debug = text0.slice(0, 700);
    out.hisseSayisi = Object.keys(out.vol).length;
  }
  res.status(200).json(out);
};
