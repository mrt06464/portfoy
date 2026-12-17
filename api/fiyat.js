// Altin: Harem (doviz.com). Dolar, euro ve BIST hisseleri: Midas.
const MIDAS = 'https://www.getmidas.com';
const HAREM = 'https://altin.doviz.com/harem';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)',
  'Accept-Language': 'tr-TR,tr;q=0.9'
};
const NUM = '(\\d{1,3}(?:\\.\\d{3})*,\\d+)';

const toNum = (s) => {
  const n = parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  return isFinite(n) ? n : null;
};
const toText = (h) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, ' ')
   .replace(/<style[\s\S]*?<\/style>/gi, ' ')
   .replace(/<[^>]+>/g, ' ')
   .replace(/&nbsp;/g, ' ')
   .replace(/\s+/g, ' ');

async function get(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return r.text();
}

async function stockPrice(sym, listHtml) {
  const key = '/canli-borsa/' + sym.toLowerCase() + '-hisse';
  const i = listHtml.indexOf(key);
  if (i >= 0) {
    const m = toText(listHtml.slice(i, i + 700)).match(new RegExp(NUM));
    if (m) return toNum(m[1]);
  }
  const page = toText(await get(MIDAS + key + '/'));
  const m = page.match(new RegExp('Son(?: Fiyat)?\\s*₺?\\s*' + NUM, 'i')) || page.match(new RegExp('₺\\s*' + NUM));
  return m ? toNum(m[1]) : null;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  const out = { gram: null, ceyrek: null, yarim: null, tam: null, usd: null, eur: null, stocks: {}, missing: [] };
  try {
    const syms = String(req.query.s || '')
      .split(',').map((s) => s.trim().toUpperCase())
      .filter((s) => /^[A-Z0-9]{2,8}$/.test(s));

    // Altin: Harem alis fiyatlari (Harem'in senden aldigi fiyat)
    try {
      const ht = toText(await get(HAREM));
      const pick = (label) => {
        const m = ht.match(new RegExp('(?<!Eski )' + label + '\\s*\\d{2}:\\d{2}\\s*' + NUM));
        return m ? toNum(m[1]) : null;
      };
      out.gram = pick('Gram Altın');
      out.ceyrek = pick('Çeyrek Altın');
      out.yarim = pick('Yarım Altın');
      out.tam = pick('Tam Altın');
      ['gram', 'ceyrek', 'yarim', 'tam'].forEach((k) => { if (!out[k]) out.missing.push(k); });
      if (req.query.debug) out.debugAltin = ht.slice(Math.max(0, ht.indexOf('Tüm Altın Fiyatları')), 1400 + Math.max(0, ht.indexOf('Tüm Altın Fiyatları')));
    } catch (e) { out.missing.push('harem-altin'); }

    // Dolar, euro, hisseler: Midas
    const html = await get(MIDAS + '/canli-borsa/');
    const text = toText(html);
    const grab = (re) => { const m = text.match(re); return m ? toNum(m[1]) : null; };
    out.usd = grab(new RegExp('USDTRY\\s*' + NUM));
    out.eur = grab(new RegExp('EURTRY\\s*' + NUM));

    await Promise.all(syms.map(async (s) => {
      try {
        const p = await stockPrice(s, html);
        if (p) out.stocks[s] = p; else out.missing.push(s);
      } catch (e) { out.missing.push(s); }
    }));

    if (req.query.debug) out.debug = text.slice(0, 1200);
    res.status(200).json(out);
  } catch (e) {
    out.error = String(e.message || e);
    res.status(502).json(out);
  }
};
