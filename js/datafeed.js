// Real-time crypto market data from five spot exchanges, called directly from the browser
// (all of these public APIs allow cross-origin requests).
//   Binance  – REST + WebSocket streaming
//   Coinbase, OKX, Bitget, Kraken – REST, polled every few seconds
// Timeframes an exchange does not provide are built by aggregating a smaller native timeframe.
import { Emitter, intervalById, alignTime, MIN, HOUR, DAY } from './util.js';
import { SYMBOLS, EXCHANGES, METALS, makeSymbol, setUniverse, saveUniverseCache, setCoinNames, findSymbol } from './symbols.js';

async function getJSON(url, timeout = 12000) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(to); }
}
const num = (v) => +v || 0;
const isoSec = (ms) => new Date(ms).toISOString();

// Aggregate ascending native bars into target-interval bars (calendar-aligned via alignTime)
function aggregate(bars, iv) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const t = alignTime(b.t, iv);
    if (!cur || cur.t !== t) { cur = { t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, _first: b.t }; out.push(cur); }
    else { if (b.h > cur.h) cur.h = b.h; if (b.l < cur.l) cur.l = b.l; cur.c = b.c; cur.v += b.v; }
  }
  if (out.length > 1 && out[0]._first !== out[0].t) out.shift(); // drop leading partial bucket
  for (const b of out) delete b._first;
  return out;
}
const asc = (bars) => bars.sort((a, b) => a.t - b.t).filter((b, i, a) => !i || b.t !== a[i - 1].t);

/* ------------------------------------------------------------------ adapters */
const BN = 'https://data-api.binance.vision';
const BG_MIX = 'https://api.bitget.com/api/v2/mix/market';
const BN_WS = ['wss://data-stream.binance.vision/ws', 'wss://stream.binance.com:9443/ws'];

const ADAPTERS = {
  BINANCE: {
    natives: { '1m': MIN, '3m': 3 * MIN, '5m': 5 * MIN, '15m': 15 * MIN, '30m': 30 * MIN, '1h': HOUR, '2h': 2 * HOUR, '4h': 4 * HOUR, '6h': 6 * HOUR, '12h': 12 * HOUR, '1d': DAY, '3d': 3 * DAY, '1w': 7 * DAY, '1M': 30 * DAY },
    stream: true,
    async universe() {
      const d = await getJSON(`${BN}/api/v3/ticker/24hr?type=MINI`, 20000);
      const syms = [], quotes = [];
      for (const x of d) {
        if (!x.symbol.endsWith('USDT') || !(num(x.quoteVolume) > 0) || !x.count) continue;
        const base = x.symbol.slice(0, -4); if (!base) continue;
        const s = makeSymbol('BINANCE', base, 'USDT', x.symbol, num(x.quoteVolume), num(x.lastPrice));
        syms.push(s); quotes.push([s.id, quoteOf(num(x.lastPrice), num(x.openPrice), num(x.highPrice), num(x.lowPrice), num(x.volume), num(x.quoteVolume))]);
      }
      return { syms, quotes };
    },
    async klines(s, nat, endTime) {
      const d = await getJSON(`${BN}/api/v3/klines?symbol=${s.native}&interval=${nat}&limit=1000${endTime ? '&endTime=' + (endTime - 1) : ''}`);
      return d.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
    },
    async latest(s, nat, n) { return this.klines(s, nat); void n; },
  },

  COINBASE: {
    // granularity in seconds; 300 candles max per request
    natives: { '1m': MIN, '5m': 5 * MIN, '15m': 15 * MIN, '1h': HOUR, '6h': 6 * HOUR, '1d': DAY },
    gran: { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '6h': 21600, '1d': 86400 },
    async universe() {
      const [prods, stats] = await Promise.all([getJSON('https://api.exchange.coinbase.com/products', 20000), getJSON('https://api.exchange.coinbase.com/products/stats', 20000)]);
      const syms = [], quotes = [];
      for (const p of prods) {
        if (p.quote_currency !== 'USD' || p.status !== 'online' || p.trading_disabled) continue;
        const st = stats[p.id]?.stats_24hour; if (!st) continue;
        const last = num(st.last), vol = num(st.volume);
        const s = makeSymbol('COINBASE', p.base_currency, 'USD', p.id, vol * last, last);
        syms.push(s); quotes.push([s.id, quoteOf(last, num(st.open), num(st.high), num(st.low), vol, vol * last)]);
      }
      return { syms, quotes };
    },
    async page(s, nat, end) {
      const g = this.gran[nat], start = end - 300 * g * 1000;
      const d = await getJSON(`https://api.exchange.coinbase.com/products/${s.native}/candles?granularity=${g}&start=${isoSec(start)}&end=${isoSec(end - 1000)}`);
      return d.map((k) => ({ t: k[0] * 1000, o: +k[3], h: +k[2], l: +k[1], c: +k[4], v: +k[5] }));
    },
    async klines(s, nat, endTime, pages = 4) {
      let end = endTime || Date.now() + 60000, out = [];
      for (let i = 0; i < pages; i++) {
        const b = await this.page(s, nat, end); if (!b.length) break;
        out = out.concat(b); end = Math.min(...b.map((x) => x.t));
      }
      return asc(out);
    },
    async latest(s, nat) { return asc(await this.page(s, nat, Date.now() + 60000)); },
  },

  OKX: {
    natives: { '1m': MIN, '3m': 3 * MIN, '5m': 5 * MIN, '15m': 15 * MIN, '30m': 30 * MIN, '1h': HOUR, '2h': 2 * HOUR, '4h': 4 * HOUR, '6h': 6 * HOUR, '12h': 12 * HOUR, '1d': DAY, '1w': 7 * DAY, '1M': 30 * DAY },
    bar: { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '2h': '2H', '4h': '4H', '6h': '6Hutc', '12h': '12Hutc', '1d': '1Dutc', '1w': '1Wutc', '1M': '1Mutc' },
    async universe() {
      const d = (await getJSON('https://www.okx.com/api/v5/market/tickers?instType=SPOT', 20000)).data || [];
      const syms = [], quotes = [];
      for (const x of d) {
        if (!x.instId.endsWith('-USDT')) continue;
        const last = num(x.last), qv = num(x.volCcy24h); if (!(qv > 0)) continue;
        const s = makeSymbol('OKX', x.instId.slice(0, -5), 'USDT', x.instId, qv, last);
        syms.push(s); quotes.push([s.id, quoteOf(last, num(x.open24h), num(x.high24h), num(x.low24h), num(x.vol24h), qv)]);
      }
      // metal perpetuals (gold, silver, platinum, palladium); volCcy24h is in the base unit (oz)
      try {
        const sw = (await getJSON('https://www.okx.com/api/v5/market/tickers?instType=SWAP', 20000)).data || [];
        for (const x of sw) {
          const b = x.instId.split('-')[0]; if (!METALS.includes(b) || x.instId !== `${b}-USDT-SWAP`) continue;
          const last = num(x.last), bv = num(x.volCcy24h);
          const s = makeSymbol('OKX', b, 'USDT', x.instId, bv * last, last, true);
          syms.push(s); quotes.push([s.id, quoteOf(last, num(x.open24h), num(x.high24h), num(x.low24h), bv, bv * last)]);
        }
      } catch { /* spot list still usable */ }
      return { syms, quotes };
    },
    // swaps report volume in contracts at k[5]; k[6] is the base-currency amount
    rows: (d, perp) => (d.data || []).map((k) => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +(perp ? k[6] : k[5]) })),
    async klines(s, nat, endTime) {
      if (!endTime) return asc(this.rows(await getJSON(`https://www.okx.com/api/v5/market/candles?instId=${s.native}&bar=${this.bar[nat]}&limit=300`), s.perp));
      let after = endTime, out = [];
      for (let i = 0; i < 3; i++) {
        const b = this.rows(await getJSON(`https://www.okx.com/api/v5/market/history-candles?instId=${s.native}&bar=${this.bar[nat]}&limit=100&after=${after}`), s.perp);
        if (!b.length) break; out = out.concat(b); after = Math.min(...b.map((x) => x.t));
      }
      return asc(out);
    },
    async latest(s, nat) { return asc(this.rows(await getJSON(`https://www.okx.com/api/v5/market/candles?instId=${s.native}&bar=${this.bar[nat]}&limit=100`), s.perp)); },
  },

  BITGET: {
    natives: { '1m': MIN, '3m': 3 * MIN, '5m': 5 * MIN, '15m': 15 * MIN, '30m': 30 * MIN, '1h': HOUR, '4h': 4 * HOUR, '6h': 6 * HOUR, '12h': 12 * HOUR, '1d': DAY, '3d': 3 * DAY, '1w': 7 * DAY, '1M': 30 * DAY },
    gran: { '1m': '1min', '3m': '3min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '6h': '6Hutc', '12h': '12Hutc', '1d': '1Dutc', '3d': '3Dutc', '1w': '1Wutc', '1M': '1Mutc' },
    async universe() {
      const d = (await getJSON('https://api.bitget.com/api/v2/spot/market/tickers', 20000)).data || [];
      const syms = [], quotes = [];
      for (const x of d) {
        if (!x.symbol.endsWith('USDT')) continue;
        const last = num(x.lastPr), qv = num(x.usdtVolume || x.quoteVolume); if (!(qv > 0)) continue;
        const s = makeSymbol('BITGET', x.symbol.slice(0, -4), 'USDT', x.symbol, qv, last);
        syms.push(s); quotes.push([s.id, quoteOf(last, num(x.open), num(x.high24h), num(x.low24h), num(x.baseVolume), qv)]);
      }
      // metal perpetuals (USDT-margined futures)
      try {
        const fu = (await getJSON(`${BG_MIX}/tickers?productType=USDT-FUTURES`, 20000)).data || [];
        for (const x of fu) {
          const b = x.symbol.slice(0, -4); if (!METALS.includes(b) || x.symbol !== b + 'USDT') continue;
          const last = num(x.lastPr), qv = num(x.usdtVolume || x.quoteVolume);
          const s = makeSymbol('BITGET', b, 'USDT', x.symbol, qv, last, true);
          syms.push(s); quotes.push([s.id, quoteOf(last, num(x.open24h), num(x.high24h), num(x.low24h), num(x.baseVolume), qv)]);
        }
      } catch { /* spot list still usable */ }
      return { syms, quotes };
    },
    // futures use upper-case hour granularities
    mixGran: { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '6h': '6Hutc', '12h': '12Hutc', '1d': '1Dutc', '3d': '3Dutc', '1w': '1Wutc', '1M': '1Mutc' },
    url(s, nat, kind, extra) {
      return s.perp
        ? `${BG_MIX}/${kind}?symbol=${s.native}&productType=USDT-FUTURES&granularity=${this.mixGran[nat]}${extra}`
        : `https://api.bitget.com/api/v2/spot/market/${kind}?symbol=${s.native}&granularity=${this.gran[nat]}${extra}`;
    },
    rows: (d) => (d.data || []).map((k) => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })),
    async klines(s, nat, endTime) {
      if (!endTime) return asc(this.rows(await getJSON(this.url(s, nat, 'candles', '&limit=1000'))));
      let end = endTime - 1, out = [];
      for (let i = 0; i < 3; i++) {
        const b = this.rows(await getJSON(this.url(s, nat, 'history-candles', `&limit=200&endTime=${end}`)));
        if (!b.length) break; out = out.concat(b); end = Math.min(...b.map((x) => x.t)) - 1;
      }
      return asc(out);
    },
    async latest(s, nat) { return asc(this.rows(await getJSON(this.url(s, nat, 'candles', '&limit=100')))); },
  },

  KRAKEN: {
    // Kraken serves only the most recent 720 candles per timeframe (no deeper history).
    natives: { '1m': MIN, '5m': 5 * MIN, '15m': 15 * MIN, '30m': 30 * MIN, '1h': HOUR, '4h': 4 * HOUR, '1d': DAY },
    mins: { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440 },
    noHistory: true,
    async pairs() {
      try { const c = JSON.parse(localStorage.getItem('ta_kraken_pairs') || 'null'); if (c && Date.now() - c.t < 7 * DAY) return c.p; } catch { /* ignore */ }
      const r = (await getJSON('https://api.kraken.com/0/public/AssetPairs', 20000)).result || {};
      const p = {};
      for (const [k, v] of Object.entries(r)) {
        if (!v.wsname || v.status && v.status !== 'online') continue;
        const [b, q] = v.wsname.split('/'); if (q !== 'USD') continue;
        p[k] = b === 'XBT' ? 'BTC' : b === 'XDG' ? 'DOGE' : b;
      }
      try { localStorage.setItem('ta_kraken_pairs', JSON.stringify({ t: Date.now(), p })); } catch { /* ignore */ }
      return p;
    },
    async universe() {
      const [pairs, tick] = await Promise.all([this.pairs(), getJSON('https://api.kraken.com/0/public/Ticker', 20000)]);
      const res = tick.result || {}, syms = [], quotes = [];
      for (const [k, base] of Object.entries(pairs)) {
        const x = res[k]; if (!x) continue;
        const last = num(x.c[0]), vol = num(x.v[1]), qv = vol * num(x.p[1]); if (!(qv > 0)) continue;
        const s = makeSymbol('KRAKEN', base, 'USD', k, qv, last);
        syms.push(s); quotes.push([s.id, quoteOf(last, num(x.o), num(x.h[1]), num(x.l[1]), vol, qv)]);
      }
      return { syms, quotes };
    },
    async klines(s, nat, endTime, since) {
      if (endTime) return [];
      const d = await getJSON(`https://api.kraken.com/0/public/OHLC?pair=${s.native}&interval=${this.mins[nat]}${since ? '&since=' + Math.floor(since / 1000) : ''}`);
      const key = Object.keys(d.result || {}).find((k) => k !== 'last');
      return key ? d.result[key].map((k) => ({ t: k[0] * 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[6] })) : [];
    },
    async latest(s, nat, n, since) { return this.klines(s, nat, null, since); },
  },
};

function quoteOf(last, open, high, low, vol, qvol) {
  const prev = open || last;
  return { last, prev, open: prev, chg: last - prev, chgPct: prev ? (last / prev - 1) * 100 : 0, high, low, vol, qvol, time: Date.now(), live: true, open_: true };
}

// Largest native timeframe that evenly builds the requested one
function nativeFor(ad, ivId) {
  const iv = intervalById(ivId);
  if (ad.natives[ivId]) return { nat: ivId, agg: false };
  let best = null;
  for (const [k, ms] of Object.entries(ad.natives)) {
    if (ms > iv.ms || ms > DAY) continue;
    if (iv.ms % ms !== 0 && iv.ms < 7 * DAY) continue;
    if (!best || ms > ad.natives[best]) best = k;
  }
  return { nat: best || '1m', agg: true };
}

/* ------------------------------------------------------------------ Binance websocket */
class BinanceWS {
  constructor(hub) { this.hub = hub; this.ws = null; this.idx = 0; this.streams = new Map(); this.reqId = 1; this.poll = null; }
  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    let opened = false;
    try { this.ws = new WebSocket(BN_WS[this.idx % BN_WS.length]); } catch { this.startPolling(); return; }
    const ws = this.ws;
    ws.onopen = () => {
      opened = true; this.stopPolling();
      const params = [...this.streams.keys()];
      for (let i = 0; i < params.length; i += 100) ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: params.slice(i, i + 100), id: this.reqId++ }));
      this.hub.emit('status', { live: true });
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (Array.isArray(m)) { for (const f of this.streams.get('!miniTicker@arr') || []) f(m); return; }
      if (m.e === 'kline') {
        const set = this.streams.get(`${m.s.toLowerCase()}@kline_${m.k.i}`);
        if (set) { const k = m.k; const bar = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }; for (const f of set) f(bar); }
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; this.ws = null;
      if (!opened) this.idx++;
      if (this.streams.size) { this.startPolling(); setTimeout(() => this.connect(), opened ? 1500 : 4000); }
    };
    ws.onerror = () => { try { ws.close(); } catch { /* */ } };
  }
  sub(stream, cb) {
    let set = this.streams.get(stream);
    if (!set) { set = new Set(); this.streams.set(stream, set); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: [stream], id: this.reqId++ })); }
    set.add(cb); this.connect();
    return () => { set.delete(cb); if (!set.size) { this.streams.delete(stream); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ method: 'UNSUBSCRIBE', params: [stream], id: this.reqId++ })); } };
  }
  // REST fallback while the socket is down (e.g. networks that block websockets)
  startPolling() {
    if (this.poll) return;
    this.poll = setInterval(async () => {
      for (const [stream, set] of this.streams) {
        if (!set.size || stream === '!miniTicker@arr') continue;
        const [sym, iv] = stream.split('@kline_');
        try { const d = await getJSON(`${BN}/api/v3/klines?symbol=${sym.toUpperCase()}&interval=${iv}&limit=2`); for (const k of d) for (const f of set) f({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }); } catch { /* */ }
      }
    }, 3000);
  }
  stopPolling() { clearInterval(this.poll); this.poll = null; }
}

/* ------------------------------------------------------------------ hub */
export class DataHub extends Emitter {
  constructor() {
    super();
    this.quotes = new Map();
    this.bws = new BinanceWS(this);
    this.interest = () => new Set();
    this.allQuotes = false;
    this.ready = false;
  }
  isLive() { return true; }
  adapter(sym) { return ADAPTERS[sym.exchange]; }
  hasHistory(sym) { return !this.adapter(sym)?.noHistory; }
  async getBars(sym, ivId, endTime) {
    const ad = this.adapter(sym); if (!ad) throw new Error('Unknown exchange');
    const iv = intervalById(ivId);
    const { nat, agg } = nativeFor(ad, ivId);
    let bars = await ad.klines(sym, nat, endTime);
    if (agg) bars = aggregate(bars, iv);
    if (endTime) bars = bars.filter((b) => b.t < endTime);
    return bars;
  }
  subscribeBars(sym, ivId, cb) {
    const ad = this.adapter(sym); if (!ad) return () => {};
    const iv = intervalById(ivId);
    const touchQuote = (bar) => {
      const q = this.quotes.get(sym.id);
      if (q && bar.c !== q.last) { q.last = bar.c; q.chg = q.last - q.prev; q.chgPct = q.prev ? (q.last / q.prev - 1) * 100 : 0; this.emit('quote', sym.id, q); }
    };
    if (ad.stream) {
      return this.bws.sub(`${sym.native.toLowerCase()}@kline_${ivId}`, (bar) => { cb(bar); touchQuote(bar); });
    }
    // polled exchanges: refresh the latest candles every few seconds
    const { nat, agg } = nativeFor(ad, ivId);
    let stopped = false, timer = null, inflight = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState !== 'hidden' && !inflight) {
        inflight = true;
        try {
          const since = alignTime(Date.now(), iv) - iv.ms;
          let bars = await ad.latest(sym, nat, 100, since);
          if (agg) bars = aggregate(bars.filter((b) => b.t >= since), iv);
          for (const b of bars.slice(-2)) cb(b);
          if (bars.length) touchQuote(bars[bars.length - 1]);
        } catch { /* transient */ }
        inflight = false;
      }
      timer = setTimeout(tick, sym.exchange === 'KRAKEN' ? 5000 : 3000);
    };
    timer = setTimeout(tick, 1500);
    return () => { stopped = true; clearTimeout(timer); };
  }
  setQuote(id, q) { this.quotes.set(id, q); this.emit('quote', id, q); }
  quote(id) { return this.quotes.get(id); }

  // Load every exchange's spot USDT/USD pairs (and a snapshot of their 24h stats)
  async loadUniverse() {
    const results = await Promise.allSettled(Object.entries(ADAPTERS).map(async ([ex, ad]) => [ex, await ad.universe()]));
    const syms = [], failed = [];
    for (const r of results) {
      if (r.status !== 'fulfilled') { failed.push(r.reason?.message); continue; }
      const [, { syms: s, quotes }] = r.value;
      syms.push(...s);
      for (const [id, q] of quotes) this.quotes.set(id, q);
    }
    if (syms.length) {
      // keep exchanges that failed this time at their cached entries
      const ok = new Set(syms.map((s) => s.exchange));
      for (const s of SYMBOLS) if (!ok.has(s.exchange)) syms.push(s);
      setUniverse(syms); saveUniverseCache();
    }
    this.ready = true;
    this.emit('universe', { count: SYMBOLS.length, failed });
    for (const [id, q] of this.quotes) this.emit('quote', id, q);
    return failed;
  }
  async loadNames() {
    try { const c = JSON.parse(localStorage.getItem('ta_coinnames') || 'null'); if (c && Date.now() - c.t < 7 * DAY) return; } catch { /* ignore */ }
    try {
      const d = await getJSON('https://api.exchange.coinbase.com/currencies', 20000);
      const map = {}; for (const c of d) if (c.details?.type === 'crypto' && c.name) map[c.id] = c.name;
      localStorage.setItem('ta_coinnames', JSON.stringify({ t: Date.now(), map }));
      setCoinNames(map); this.emit('universe', { count: SYMBOLS.length, names: true });
    } catch { /* names are cosmetic */ }
  }
  // Refresh 24h quotes: Binance streams; the others are polled for exchanges in use
  async startQuotes() {
    if (this.started) return; this.started = true;
    await this.loadUniverse();
    this.loadNames();
    this.bws.sub('!miniTicker@arr', (arr) => {
      for (const x of arr) {
        const s = findSymbol('BINANCE:' + x.s); if (!s) continue;
        this.setQuote(s.id, quoteOf(+x.c, +x.o, +x.h, +x.l, +x.v, +x.q));
      }
    });
    const pollOthers = async () => {
      if (document.visibilityState !== 'hidden') {
        const want = this.interest();
        for (const ex of ['COINBASE', 'OKX', 'BITGET', 'KRAKEN']) {
          if (!this.allQuotes && ![...want].some((id) => id.startsWith(ex + ':'))) continue;
          try { const { quotes } = await ADAPTERS[ex].universe(); for (const [id, q] of quotes) if (want.has(id) || this.allQuotes) this.setQuote(id, q); else this.quotes.set(id, q); } catch { /* transient */ }
        }
      }
      setTimeout(pollOthers, 20000);
    };
    setTimeout(pollOthers, 20000);
  }
}

export const hub = new DataHub();
export { EXCHANGES };
