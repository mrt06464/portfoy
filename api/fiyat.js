// Altin: Harem (doviz.com). Dolar, euro ve BIST hisseleri: Midas. Brent petrol: doviz.com.
// Her kalem icin fiyatin yani sira gunluk degisim yuzdesi (chg) de dondurulur.
const MIDAS = 'https://www.getmidas.com';
const HAREM = 'https://altin.doviz.com/harem';
const BRENT = 'https://m.doviz.com/emtia/brent-petrol';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)',
  'Accept-Language': 'tr-TR,tr;q=0.9'
};
const NUM = '(\\d{1,3}(?:\\.\\d{3})*,\\d+)';
const PCT = '(-?\\d+(?:,\\d+)?)';
const GOLD = {
  gram: 'Gram Altın', ceyrek: 'Çeyrek Altın', yarim: 'Yarım Altın', tam: 'Tam Altın',
  ata: 'Ata Altın', ons: 'Ons Altın', gumus: 'Gram Gümüş'
};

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
// Metindeki ilk yuzdeyi bulur: "-1,02%" ya da "%1,02"
const pctOf = (s) => {
  const m = s.match(/(-?\d+(?:,\d+)?)\s*%|%\s*(-?\d+(?:,\d+)?)/);
  return m ? toNum(m[1] || m[2]) : null;
};

async function get(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return r.text();
}

// Midas hisse listesinden: [son fiyat, gunluk degisim %]
async function stockQuote(sym, listHtml) {
  const key = '/canli-borsa/' + sym.toLowerCase() + '-hisse';
  const i = listHtml.indexOf(key);
  if (i >= 0) {
    let end = listHtml.indexOf('/canli-borsa/', i + key.length);
    if (end < 0 || end > i + 1500) end = i + 1500;
    const t = toText(listHtml.slice(i, end));
    const m = t.match(new RegExp(NUM));
    if (m) return [toNum(m[1]), pctOf(t.slice(t.indexOf(m[1]) + m[1].length))];
  }
  const page = toText(await get(MIDAS + key + '/'));
  const m = page.match(new RegExp('Son(?: Fiyat)?\\s*₺?\\s*' + NUM, 'i')) || page.match(new RegExp('₺\\s*' + NUM));
  return [m ? toNum(m[1]) : null, null];
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  const out = { stocks: {}, chg: {}, missing: [] };
  Object.keys(GOLD).concat(['usd', 'eur', 'brent']).forEach((k) => { out[k] = null; });
  const dbg = !!req.query.debug;
  const syms = String(req.query.s || '')
    .split(',').map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9]{2,8}$/.test(s));

  // Altin: Harem alis fiyatlari + gunluk degisim
  const altin = async () => {
    try {
      const ht = toText(await get(HAREM));
      Object.keys(GOLD).forEach((k) => {
        const label = GOLD[k];
        const full = ht.match(new RegExp('(?<!Eski )' + label + '\\s*\\d{2}:\\d{2}\\s*' + NUM + '\\s*' + NUM + '\\s*%\\s*' + PCT));
        if (full) { out[k] = toNum(full[1]); out.chg[k] = toNum(full[3]); return; }
        const m = ht.match(new RegExp('(?<!Eski )' + label + '\\s*\\d{2}:\\d{2}\\s*' + NUM));
        if (m) out[k] = toNum(m[1]); else out.missing.push(k);
      });
      if (dbg) out.debugAltin = ht.slice(Math.max(0, ht.indexOf('Tüm Altın Fiyatları')), 1400 + Math.max(0, ht.indexOf('Tüm Altın Fiyatları')));
    } catch (e) { out.missing.push('harem-altin'); }
  };

  // Brent petrol + doviz.com ust seridindeki dolar/euro degisimi
  let tick = {};
  const brent = async () => {
    try {
      const t = toText(await get(BRENT));
      const tk = (label) => {
        const m = t.match(new RegExp(label + '\\s*(?:\\$\\s*)?' + NUM + '\\s*%\\s*' + PCT, 'i'));
        return m ? { v: toNum(m[1]), c: toNum(m[2]) } : null;
      };
      tick = { usd: tk('DOLAR'), eur: tk('EURO') };
      const m = t.match(new RegExp('Son\\s*\\(\\d{2}:\\d{2}\\)\\s*\\$\\s*' + NUM + '\\s*%\\s*' + PCT, 'i'));
      if (m) { out.brent = toNum(m[1]); out.chg.brent = toNum(m[2]); }
      else {
        const b = tk('BRENT');
        if (b) { out.brent = b.v; out.chg.brent = b.c; } else out.missing.push('brent');
      }
      if (dbg) out.debugBrent = t.slice(t.indexOf('Brent Petrol'), t.indexOf('Brent Petrol') + 400);
    } catch (e) { out.missing.push('brent'); }
  };

  // Dolar, euro, hisseler: Midas
  const midas = async () => {
    try {
      const html = await get(MIDAS + '/canli-borsa/');
      const text = toText(html);
      const grab = (name) => {
        const m = text.match(new RegExp(name + '\\s*' + NUM));
        return m ? { v: toNum(m[1]), c: pctOf(text.slice(text.indexOf(m[0]) + m[0].length, text.indexOf(m[0]) + m[0].length + 80)) } : null;
      };
      out.midasUsd = grab('USDTRY'); out.midasEur = grab('EURTRY');
      await Promise.all(syms.map(async (s) => {
        try {
          const q = await stockQuote(s, html);
          if (q[0]) { out.stocks[s] = q[0]; if (q[1] != null) out.chg['s:' + s] = q[1]; }
          else out.missing.push(s);
        } catch (e) { out.missing.push(s); }
      }));
      if (dbg) out.debug = text.slice(0, 1200);
    } catch (e) { out.missing.push('midas'); }
  };

  await Promise.all([altin(), brent(), midas()]);

  ['usd', 'eur'].forEach((k) => {
    const mi = k === 'usd' ? out.midasUsd : out.midasEur;
    out[k] = (mi && mi.v) || (tick[k] && tick[k].v) || null;
    const c = tick[k] ? tick[k].c : (mi ? mi.c : null);
    if (c != null) out.chg[k] = c;
    if (!out[k]) out.missing.push(k);
  });
  delete out.midasUsd; delete out.midasEur;

  res.status(200).json(out);
};
