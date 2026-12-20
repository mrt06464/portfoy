// Grafik verisi (mum): Yahoo Finance. fiyat.js'e dokunmaz.
// Adres: /api/grafik?k=<kalem>&r=<sure>
//   k: gram, ceyrek, yarim, tam, ata, ons, gumus, usd, eur, brent veya s:THYAO
//   r: Günlük, 1H, 1A, 3A, 6A, 1Y
// Cikti: { c: [[zaman, acilis, yuksek, dusuk, kapanis, hacim], ...], note }
// Kontrol icin adresin sonuna &debug=1 ekle.
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; PortfoyTakip/1.0)', 'Accept': 'application/json' };
const RANGES = {
  'Günlük': ['1d', '5m'], '1H': ['5d', '30m'], '1A': ['1mo', '1d'],
  '3A': ['3mo', '1d'], '6A': ['6mo', '1d'], '1Y': ['1y', '1d']
};
const OZ = 31.1035;
// Altin: ons ($) x dolar / 31,1035 = gram. Carpan: saf altin gram karsiligi (yaklasik).
const GOLD = { gram: 1, ceyrek: 1.6065, yarim: 3.213, tam: 6.426, ata: 6.61 };

async function yahoo(sym, range, interval, errs) {
  for (const host of ['query1', 'query2']) {
    try {
      const url = 'https://' + host + '.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) +
        '?range=' + range + '&interval=' + interval + '&includePrePost=false';
      const r = await fetch(url, { headers: HEADERS });
      if (!r.ok) throw new Error(host + ' ' + sym + ' ' + r.status);
      const j = await r.json();
      const x = j && j.chart && j.chart.result && j.chart.result[0];
      if (!x || !x.timestamp) throw new Error(sym + ' veri yok');
      const q = x.indicators.quote[0], out = [];
      x.timestamp.forEach((t, i) => {
        const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
        if ([o, h, l, c].every((v) => v != null && isFinite(v))) out.push([t * 1000, o, h, l, c, q.volume[i] || 0]);
      });
      if (out.length >= 2) return out;
      throw new Error(sym + ' yetersiz veri');
    } catch (e) { errs.push(e.message); }
  }
  return null;
}

// Seriyi dolar kuruyla carpip bolenle cevirir (son bilinen kuru kullanir)
function convert(series, fx, mul, div) {
  let j = 0;
  return series.map(([t, o, h, l, c, v]) => {
    while (j + 1 < fx.length && fx[j + 1][0] <= t) j++;
    const k = fx[j][4] * mul / div;
    return [t, o * k, h * k, l * k, c * k, 0];
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  const k = String(req.query.k || ''), rg = RANGES[req.query.r] || RANGES['1A'];
  const errs = [], dbg = !!req.query.debug;
  let c = null, note = '';
  try {
    if (/^s:[A-Za-z0-9]{2,8}$/.test(k)) {
      c = await yahoo(k.slice(2).toUpperCase() + '.IS', rg[0], rg[1], errs);
      note = 'Hisse verisi gecikmelidir.';
    } else if (k === 'usd') c = await yahoo('USDTRY=X', rg[0], rg[1], errs);
    else if (k === 'eur') c = await yahoo('EURTRY=X', rg[0], rg[1], errs);
    else if (k === 'brent') { c = await yahoo('BZ=F', rg[0], rg[1], errs); note = 'Brent, dolar cinsinden.'; }
    else if (k === 'ons') { c = await yahoo('GC=F', rg[0], rg[1], errs); note = 'Ons altın, dolar cinsinden.'; }
    else if (GOLD[k] || k === 'gumus') {
      const [m, fx] = await Promise.all([
        yahoo(k === 'gumus' ? 'SI=F' : 'GC=F', rg[0], rg[1], errs),
        yahoo('USDTRY=X', rg[0], rg[1], errs)
      ]);
      if (m && fx) {
        c = convert(m, fx, k === 'gumus' ? 1 : GOLD[k], OZ);
        note = 'Ons ve dolardan hesaplanır, serbest piyasa fiyatından küçük farklar olabilir.';
      }
    }
  } catch (e) { errs.push(e.message); }
  const out = c ? { c, note } : { c: [], note: '' };
  if (dbg || !c) out.err = errs;
  res.status(c ? 200 : 502).json(out);
};
