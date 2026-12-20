// Piyasa haberleri: birden cok kaynaktan toplanir, en yeni uste gelir.
// Cikti: { items: [ { t: baslik, u: adres, s: kaynak, d: ISO tarih } ] } (en fazla 10)
// Hangi kaynak calisiyor gormek icin adresin sonuna ?debug=1 ekle.
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)',
  'Accept-Language': 'tr-TR,tr;q=0.9',
  'Accept': 'application/rss+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5'
};
const BP = 'https://bigpara.hurriyet.com.tr';
// f: 1 ise genel ekonomi akisidir, sadece piyasa kelimesi gecen basliklar alinir.
// mode: 'all' ise tum adresler birlestirilir, 'first' ise ilk calisan adres kullanilir.
const SOURCES = [
  { s: 'BloombergHT', urls: ['https://www.bloomberght.com/rss'], f: 0 },
  { s: 'Bigpara', html: 'bigpara', mode: 'all', f: 0,
    urls: [BP + '/haberler/piyasa-haberleri/', BP + '/borsa/haber/', BP + '/doviz/haber/', BP + '/altin/haber/'] },
  { s: 'Investing.com', mode: 'all', f: 0, urls: ['https://tr.investing.com/rss/news.rss', 'https://tr.investing.com/rss/news_25.rss'] },
  { s: 'TradingView', html: 'tv', urls: ['https://tr.tradingview.com/news/'], f: 0 },
  { s: 'Dünya', urls: ['https://www.dunya.com/rss'], f: 1 },
  { s: 'Ekonomim', urls: ['https://www.ekonomim.com/rss'], f: 1 },
  { s: 'AA', urls: ['https://www.aa.com.tr/tr/rss/default?cat=ekonomi'], f: 1 },
  { s: 'Habertürk', urls: ['https://www.haberturk.com/rss/ekonomi.xml'], f: 1 },
  { s: 'NTV', urls: ['https://www.ntv.com.tr/ekonomi.rss'], f: 1 },
  { s: 'CNN Türk', urls: ['https://www.cnnturk.com/feed/rss/ekonomi/news'], f: 1 },
  { s: 'Sabah', urls: ['https://www.sabah.com.tr/rss/ekonomi.xml'], f: 1 },
  { s: 'Hürriyet', urls: ['https://www.hurriyet.com.tr/rss/ekonomi'], f: 1 },
  { s: 'TRT Haber', urls: ['https://www.trthaber.com/ekonomi_articles.rss'], f: 1 }
];
const KEYS = /borsa|bist|endeks|hisse|dolar|euro|altın|gümüş|petrol|brent|faiz|enflasyon|merkez bankası|tcmb|\bfed\b|ecb|tahvil|piyasa|\bons\b|kripto|bitcoin|döviz|ihracat|ithalat|büyüme|bilanço|temettü|halka arz|swap|rezerv|yatırım|kâr|kar payı/;
// Piyasayla ilgisiz ya da onemsiz haberler (Investing'in kurum ici hisse alim-satim haberleri, magazin, spor, sinema...)
const NEG = /insider-trading|\/spor\/|\/magazin|\/yasam\/|\/kultur-sanat|gişe|hollywood|\bfilm\b|\bdizi\b|ünlü|astroloji|burç|hava durumu|maç|süper lig|transfer|konser|şarkıcı/i;
const PER_SOURCE_MAX = 3, TOTAL = 10, TIMEOUT = 4500, DEADLINE = 8500;

const clean = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;|&#x27;|&#8217;|&rsquo;/g, '’')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&amp;/g, '&')
  .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
  .replace(/\s+/g, ' ').trim();

const shorten = (t) => { t = t.split(/\s*\|\|\s*/)[0].trim(); return t.length > 130 ? t.slice(0, 127).replace(/\s+\S*$/, '') + '…' : t; };

async function get(url) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { headers: HEADERS, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return await r.text();
  } finally { clearTimeout(tm); }
}

function isoOf(v) {
  if (!v) return null;
  if (/^\d{9,13}$/.test(v)) v = +v < 1e11 ? +v * 1000 : +v;
  const d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
}
const relMs = (n, u) => +n * (/^dk|^dakika/i.test(u) ? 6e4 : /^sa/i.test(u) ? 36e5 : 864e5);
const absUrl = (u, base) => (u.startsWith('/') ? new URL(base).origin + u : u).replace(/&amp;/g, '&');
const halved = (t) => { const h = Math.floor(t.length / 2), a = t.slice(0, h).trim(), b = t.slice(h).trim(); return a && a === b ? a : t; };

function parseRss(xml) {
  return (xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || []).map((b) => {
    const tag = (n) => { const m = b.match(new RegExp('<' + n + '\\b[^>]*>([\\s\\S]*?)<\\/' + n + '>', 'i')); return m ? clean(m[1]) : ''; };
    let u = tag('link');
    if (!u) { const m = b.match(/<link\b[^>]*href="([^"]+)"/i); u = m ? m[1] : ''; }
    return { t: tag('title'), u, d: isoOf(tag('pubDate') || tag('updated') || tag('published') || tag('dc:date')) };
  });
}

// Bigpara: baslik baglantisi + yaninda "5 sa once" gibi goreli zaman
function parseBigpara(html, base) {
  const out = [], seen = {}, re = /<a\b[^>]*href="([^"]*_ID(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let t = clean(m[3]);
    if (t.length < 20 || seen[m[2]]) continue;
    let rel = t.match(/^(\d+)\s*(dk|dakika|sa|saat|gün)\s*önce\s+([\s\S]+)$/i);
    if (rel) t = rel[3]; else rel = html.slice(re.lastIndex, re.lastIndex + 600).match(/(\d+)\s*(dk|dakika|sa|saat|gün)\s*önce/i);
    if (!rel) continue;
    t = halved(t);
    if (t.length < 15) continue;
    seen[m[2]] = 1;
    out.push({ t, u: absUrl(m[1], base), d: new Date(Date.now() - relMs(rel[1], rel[2])).toISOString() });
  }
  return out;
}

// TradingView: sayfada zaman bilgisi bulunabilirse alinir (olmazsa o haber atlanir)
function parseTv(html, base) {
  const out = [], seen = {}, re = /<a\b[^>]*href="(\/news\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const t = halved(clean(m[2]));
    if (t.length < 20 || seen[m[1]]) continue;
    const near = html.slice(Math.max(0, m.index - 300), re.lastIndex + 400);
    const dm = near.match(/(?:event-time|datetime)="([^"]+)"/i);
    const d = dm ? isoOf(dm[1]) : null;
    if (!d) continue;
    seen[m[1]] = 1;
    out.push({ t, u: absUrl(m[1], base), d });
  }
  return out;
}

async function fromSource(src, dbg) {
  const info = { s: src.s, n: 0 };
  let items = [];
  for (const url of src.urls) {
    try {
      const body = await get(url);
      const part = src.html === 'bigpara' ? parseBigpara(body, url)
        : src.html === 'tv' ? parseTv(body, url)
        : parseRss(body);
      items = items.concat(part);
      if (part.length && src.mode !== 'all') break;
    } catch (e) { info.err = (info.err ? info.err + '; ' : '') + e.message; }
  }
  items = items.filter((x) => x.t && /^https?:\/\//.test(x.u || '') && !NEG.test(x.u + ' ' + x.t.toLocaleLowerCase('tr-TR')));
  if (src.f) items = items.filter((x) => KEYS.test(x.t.toLocaleLowerCase('tr-TR')));
  info.n = items.length;
  if (!dbg) delete info.err;
  return { items: items.map((x) => ({ ...x, s: src.s })), info };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=180');
  const dbg = !!req.query.debug;
  const timeout = new Promise((r) => setTimeout(() => r(null), DEADLINE));
  const results = await Promise.all(SOURCES.map((src) =>
    Promise.race([fromSource(src, dbg).catch((e) => ({ items: [], info: { s: src.s, n: 0, err: e.message } })), timeout])
      .then((r) => r || { items: [], info: { s: src.s, n: 0, err: 'zaman asimi' } })));

  const now = Date.now(), seen = {}, all = [];
  results.forEach((r) => r.items.forEach((x) => {
    const key = x.t.toLocaleLowerCase('tr-TR').replace(/[^a-z0-9ğüşıöç]/g, '').slice(0, 45);
    if (seen[key]) return;
    seen[key] = 1;
    let ms = x.d ? Date.parse(x.d) : 0;
    if (ms > now + 6e5) ms = now;                      // gelecekte gorunen zamani duzelt
    if (ms) all.push({ t: shorten(x.t), u: x.u, s: x.s, d: new Date(ms).toISOString(), ms });
  }));
  all.sort((a, b) => b.ms - a.ms);

  // Kaynak cesitliligi: her kaynaktan en fazla 4, yetmezse kalanlarla doldur
  const cnt = {}, pick = [], rest = [];
  all.forEach((x) => { cnt[x.s] = (cnt[x.s] || 0) + 1; (cnt[x.s] <= PER_SOURCE_MAX ? pick : rest).push(x); });
  const out = pick.concat(rest).slice(0, TOTAL).sort((a, b) => b.ms - a.ms)
    .map(({ t, u, s, d }) => ({ t, u, s, d }));

  const body = { items: out };
  if (dbg) body.kaynaklar = results.map((r) => r.info);
  res.status(200).json(body);
};
