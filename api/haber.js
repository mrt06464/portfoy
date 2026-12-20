// Piyasa haberleri: Midas'in Kulaklari sayfalarindan en yeni basliklar.
// Cikti: { items: [ { t: baslik, u: adres, s: kaynak, d: 'YYYY-MM-DD' } ] } (en yeni uste, en fazla 10)
// Kontrol icin adresin sonuna ?debug=1 ekle.
const MIDAS = 'https://www.getmidas.com';
const PAGES = [
  MIDAS + '/midas-kulaklari/haberleri/',
  MIDAS + '/midas-kulaklari/haberleri/bist-sirket-haberleri/'
];
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)',
  'Accept-Language': 'tr-TR,tr;q=0.9'
};
const MONTHS = { ocak: 1, şubat: 2, mart: 3, nisan: 4, mayıs: 5, haziran: 6, temmuz: 7, ağustos: 8, eylül: 9, ekim: 10, kasım: 11, aralık: 12 };
const MON = '(Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık)';

const toText = (h) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, ' ')
   .replace(/<style[\s\S]*?<\/style>/gi, ' ')
   .replace(/<[^>]+>/g, ' ')
   .replace(/&nbsp;/g, ' ')
   .replace(/&amp;/g, '&')
   .replace(/&#8217;|&rsquo;/g, '’')
   .replace(/&#8211;/g, '–')
   .replace(/&quot;/g, '"')
   .replace(/&#039;|&#8216;/g, "'")
   .replace(/\s+/g, ' ')
   .trim();

async function get(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.text();
}

function parseDate(t) {
  let m = t.match(new RegExp(MON + '\\s+(\\d{1,2}),\\s*(\\d{4})', 'i'));
  let d, mo, y;
  if (m) { mo = m[1]; d = m[2]; y = m[3]; }
  else {
    m = t.match(new RegExp('(\\d{1,2})\\s+' + MON + '\\s+(\\d{4})', 'i'));
    if (!m) return null;
    d = m[1]; mo = m[2]; y = m[3];
  }
  const n = MONTHS[mo.toLocaleLowerCase('tr-TR')];
  return n ? y + '-' + String(n).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null;
}

function parse(html, found) {
  const re = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let u = m[1].replace(/&amp;/g, '&');
    if (u.startsWith('/')) u = MIDAS + u;
    const idm = u.match(/\/midasin-kulaklari(?:-ow)?\/[^\/?#]+-p-(\d+)\/?$/);
    if (!idm) continue;
    const text = toText(m[2]);
    if (!text) continue;
    const e = found[u] || (found[u] = { u, id: +idm[1], texts: [] });
    e.texts.push(text);
  }
}

function finish(e) {
  const clean = e.texts.filter((x) => x.length >= 15 && !/Devamını Oku/i.test(x));
  let t = clean.sort((a, b) => a.length - b.length)[0];
  const longest = e.texts.sort((a, b) => b.length - a.length)[0] || '';
  if (!t) {
    t = longest.split(/Devamını Oku/i)[0]
      .replace(new RegExp(MON + '\\s+\\d{1,2},\\s*\\d{4}', 'i'), '')
      .replace(/•?\s*\d+\s*dakika okuma süresi/i, '')
      .trim().slice(0, 140);
  }
  const d = parseDate(longest) || parseDate(e.texts.join(' '));
  return t && t.length >= 10 ? { t, u: e.u, s: 'Midas', d, id: e.id } : null;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  const dbg = !!req.query.debug;
  const out = { items: [] };
  const found = {};
  const htmls = await Promise.all(
    PAGES.map((u) => get(u).catch((e) => { out.err = (out.err || '') + e.message + '; '; return ''; }))
  );
  htmls.forEach((h) => parse(h, found));
  const all = Object.values(found).map(finish).filter(Boolean).sort((a, b) => b.id - a.id);
  out.items = all.slice(0, 10).map(({ t, u, s, d }) => ({ t, u, s, d }));
  if (dbg) {
    out.bulunan = Object.keys(found).length;
    out.sayfaBoyutu = htmls.map((h) => h.length);
  }
  res.status(200).json(out);
};
