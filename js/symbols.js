// Crypto symbol universe across the five supported spot exchanges. The full list is loaded live
// from each exchange (see datafeed.js); a cached copy (or a small seed) is used until it arrives.
import { el, hashStr } from './util.js';

export const EXCHANGES = {
  BINANCE: { id: 'BINANCE', name: 'Binance', short: 'BIN', color: '#F0B90B' },
  COINBASE: { id: 'COINBASE', name: 'Coinbase', short: 'CB', color: '#0052FF' },
  OKX: { id: 'OKX', name: 'OKX', short: 'OKX', color: '#8C8C8C' },
  BITGET: { id: 'BITGET', name: 'Bitget', short: 'BG', color: '#00C2D1' },
  KRAKEN: { id: 'KRAKEN', name: 'Kraken', short: 'KRK', color: '#7132F5' },
};
export const EXCHANGE_IDS = Object.keys(EXCHANGES);

// Filter tabs used by search / screener / hotlists (kept under the old name for callers)
export const TYPES = [{ id: 'all', label: 'All' }, ...EXCHANGE_IDS.map((id) => ({ id, label: EXCHANGES[id].name }))];
export const matchesFilter = (s, f) => !f || f === 'all' || s.exchange === f;

const QUOTE_NAMES = { USDT: 'TetherUS', USD: 'U.S. Dollar', USDC: 'USD Coin' };
const NAMES = {
  BTC: 'Bitcoin', ETH: 'Ethereum', BNB: 'BNB', SOL: 'Solana', XRP: 'XRP', ADA: 'Cardano', DOGE: 'Dogecoin', TRX: 'TRON', AVAX: 'Avalanche',
  LINK: 'Chainlink', DOT: 'Polkadot', LTC: 'Litecoin', BCH: 'Bitcoin Cash', TON: 'Toncoin', SHIB: 'Shiba Inu', PEPE: 'Pepe', SUI: 'Sui',
  APT: 'Aptos', ARB: 'Arbitrum', OP: 'Optimism', NEAR: 'NEAR Protocol', UNI: 'Uniswap', ATOM: 'Cosmos', FIL: 'Filecoin', XLM: 'Stellar',
  AAVE: 'Aave', INJ: 'Injective', ETC: 'Ethereum Classic', HBAR: 'Hedera', ICP: 'Internet Computer', VET: 'VeChain', ALGO: 'Algorand',
  MKR: 'Maker', RNDR: 'Render', RENDER: 'Render', IMX: 'Immutable', STX: 'Stacks', GRT: 'The Graph', SAND: 'The Sandbox', MANA: 'Decentraland',
  AXS: 'Axie Infinity', CRV: 'Curve DAO', LDO: 'Lido DAO', FET: 'Fetch.ai', TAO: 'Bittensor', WIF: 'dogwifhat', BONK: 'Bonk', FLOKI: 'FLOKI',
  SEI: 'Sei', TIA: 'Celestia', JUP: 'Jupiter', PYTH: 'Pyth Network', ENA: 'Ethena', ONDO: 'Ondo', WLD: 'Worldcoin', POL: 'Polygon',
  MATIC: 'Polygon', KAS: 'Kaspa', XMR: 'Monero', ZEC: 'Zcash', DASH: 'Dash', EOS: 'EOS', XTZ: 'Tezos', THETA: 'Theta Network', EGLD: 'MultiversX',
  FTM: 'Fantom', S: 'Sonic', HYPE: 'Hyperliquid', TRUMP: 'Official Trump', USDC: 'USD Coin', FDUSD: 'First Digital USD', DAI: 'Dai',
  STRK: 'Starknet', JTO: 'Jito', RUNE: 'THORChain', GALA: 'Gala', APE: 'ApeCoin', CHZ: 'Chiliz', SNX: 'Synthetix', COMP: 'Compound', '1INCH': '1inch',
  KSM: 'Kusama', QNT: 'Quant', ENS: 'Ethereum Name Service', BLUR: 'Blur', DYDX: 'dYdX', GMX: 'GMX', PENDLE: 'Pendle', ORDI: 'ORDI', NOT: 'Notcoin',
  XAU: 'Gold', XAG: 'Silver', XPT: 'Platinum', XPD: 'Palladium',
  BOME: 'BOOK OF MEME', PENGU: 'Pudgy Penguins', VIRTUAL: 'Virtuals Protocol', AERO: 'Aerodrome', XDC: 'XDC Network', IOTA: 'IOTA', NEO: 'NEO',
};
let extraNames = {};
try { extraNames = JSON.parse(localStorage.getItem('ta_coinnames') || '{}').map || {}; } catch { /* ignore */ }
export function setCoinNames(map) { extraNames = map || {}; for (const s of SYMBOLS) s.name = displayName(s.base, s.quote) + (s.perp ? ' Perpetual' : ''); }
export const coinName = (base) => NAMES[base] || extraNames[base] || base;
const displayName = (base, quote) => `${coinName(base)} / ${QUOTE_NAMES[quote] || quote}`;

// `perp` marks a USDT-margined perpetual contract (used for the metals: gold, silver, platinum, palladium)
export const METALS = ['XAU', 'XAG', 'XPT', 'XPD'];
export function makeSymbol(exchange, base, quote, native, vol = 0, price = 0, perp = false) {
  const symbol = base + quote + (perp ? '.P' : '');
  const name = displayName(base, quote) + (perp ? ' Perpetual' : '');
  return { id: `${exchange}:${symbol}`, exchange, symbol, base, quote, native, name, type: METALS.includes(base) ? 'metal' : 'crypto', perp, feed: exchange, vol, price };
}

// Minimal seed so saved layouts and the default watchlist resolve before the live list arrives
const SEED = [
  ...['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA', 'TRX', 'AVAX', 'LINK', 'DOT', 'LTC', 'BCH', 'TON', 'SUI', 'PEPE', 'SHIB', 'NEAR', 'APT', 'ARB', 'OP', 'UNI', 'ATOM', 'AAVE', 'INJ', 'FIL', 'XLM', 'ETC'].map((b) => makeSymbol('BINANCE', b, 'USDT', b + 'USDT')),
  ...['BTC', 'ETH', 'SOL', 'XRP', 'DOGE'].map((b) => makeSymbol('COINBASE', b, 'USD', `${b}-USD`)),
  ...['BTC', 'ETH', 'SOL'].map((b) => makeSymbol('OKX', b, 'USDT', `${b}-USDT`)),
  ...['BTC', 'ETH', 'SOL'].map((b) => makeSymbol('BITGET', b, 'USDT', `${b}USDT`)),
  makeSymbol('KRAKEN', 'BTC', 'USD', 'XXBTZUSD'), makeSymbol('KRAKEN', 'ETH', 'USD', 'XETHZUSD'), makeSymbol('KRAKEN', 'SOL', 'USD', 'SOLUSD'),
  ...METALS.map((b) => makeSymbol('BITGET', b, 'USDT', b + 'USDT', 0, 0, true)),
  ...METALS.map((b) => makeSymbol('OKX', b, 'USDT', `${b}-USDT-SWAP`, 0, 0, true)),
];

export const SYMBOLS = [];
const byId = new Map();
const CACHE_KEY = 'ta_universe_v1';

export function setUniverse(list) {
  // keep any symbol currently referenced but missing from the new list (e.g. a delisting) to avoid breakage
  const next = new Map(list.map((s) => [s.id, s]));
  for (const s of SYMBOLS) if (!next.has(s.id) && s.keep) next.set(s.id, s);
  const all = [...next.values()].sort((a, b) => (b.vol || 0) - (a.vol || 0));
  SYMBOLS.length = 0; SYMBOLS.push(...all);
  byId.clear(); for (const s of SYMBOLS) byId.set(s.id, s);
  venues.clear();
  for (const s of SYMBOLS) { let v = venues.get(s.base); if (!v) venues.set(s.base, v = new Set()); v.add(s.exchange); }
}
const venues = new Map();
// true when the coin trades on at least `n` of the supported exchanges
export const multiVenue = (s, n = 2) => (venues.get(s.base)?.size || 0) >= n;
export function saveUniverseCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), l: SYMBOLS.map((s) => [s.exchange, s.base, s.quote, s.native, Math.round(s.vol || 0), s.price || 0, s.perp ? 1 : 0]) })); } catch { /* quota */ }
}
(function init() {
  let list = SEED;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (c && c.l && c.l.length > 50) {
      list = c.l.map(([ex, b, q, n, v, p, pp]) => makeSymbol(ex, b, q, n, v, p, !!pp));
      const have = new Set(list.map((s) => s.id));
      for (const s of SEED) if (s.perp && !have.has(s.id)) list.push(s); // caches written before metals existed
    }
  } catch { /* ignore */ }
  setUniverse(list);
})();

const LEGACY_EX = new Set(['NASDAQ', 'NYSE', 'SP', 'DJ', 'CBOE', 'XETR', 'FTSE', 'TVC', 'HSI', 'INDEX', 'FX', 'OANDA', 'NYMEX', 'ICE', 'COMEX', 'CME']);
export const isLegacyId = (id) => typeof id === 'string' && LEGACY_EX.has(id.split(':')[0]);

export function findSymbol(q) {
  if (!q) return null;
  const s = byId.get(q) || byId.get(String(q).toUpperCase());
  if (s) return s;
  const u = String(q).toUpperCase().replace(/^.*:/, '').replace(/[-/]/g, '');
  const m = /^(XAU|XAG|XPT|XPD)(USDT?)?(\.P)?$/.exec(u);
  if (m) return byId.get(`BITGET:${m[1]}USDT.P`) || byId.get(`OKX:${m[1]}USDT.P`) || null;
  return SYMBOLS.find((x) => x.symbol === u && x.exchange === 'BINANCE') || SYMBOLS.find((x) => x.symbol === u) || SYMBOLS.find((x) => x.symbol === u + 'USDT') || SYMBOLS.find((x) => x.base === u) || null;
}

export function searchSymbols(q, filter = 'all', limit = 200) {
  const u = (q || '').trim().toUpperCase().replace(/[-/ ]/g, '');
  const list = SYMBOLS.filter((s) => matchesFilter(s, filter));
  if (!u) return list.slice(0, limit);
  const scored = [];
  for (const s of list) {
    let sc = -1;
    if (s.base === u || s.symbol === u || (s.perp && u.length >= 3 && (s.symbol.startsWith(u) || s.name.toUpperCase().startsWith(u)))) sc = 0;
    else if (s.symbol.startsWith(u)) sc = 1;
    else if (s.base.includes(u)) sc = 2;
    else if (s.name.toUpperCase().includes(u)) sc = 3;
    else if (EXCHANGES[s.exchange].name.toUpperCase().includes(u)) sc = 4;
    if (sc >= 0) scored.push([sc, s]);
  }
  // equal scores keep volume order (SYMBOLS is pre-sorted by 24h volume)
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1]);
}

export function symbolPrecision(s, price) {
  const a = Math.abs(price || s?.price || 0);
  if (!a) return 2;
  if (a >= 1000) return 2; if (a >= 10) return 3; if (a >= 1) return 4; if (a >= 0.1) return 5; if (a >= 0.01) return 5;
  if (a >= 0.001) return 6; if (a >= 0.0001) return 7; return 8;
}

export const SYMBOL_COLORS = { crypto: '#f7931a' };
const BADGE_COLORS = ['#F7931A', '#627EEA', '#26A17B', '#E84142', '#2A5ADA', '#9945FF', '#C2A633', '#00AAE4', '#E6007A', '#FF007A', '#8247E5', '#14B8A6'];
const METAL_COLORS = { XAU: 'linear-gradient(135deg,#f6d365,#c99a1e)', XAG: 'linear-gradient(135deg,#e6e9ee,#8e96a3)', XPT: 'linear-gradient(135deg,#d9dde3,#6f7b8a)', XPD: 'linear-gradient(135deg,#cfd3d6,#7d8a8f)' };
const badgeColor = (base) => BADGE_COLORS[hashStr(base) % BADGE_COLORS.length];

const COIN_ICONS = new Set('$PAC,0XBTC,1INCH,2GIVE,AAVE,ABT,ACT,ACTN,ADA,ADD,ADX,AE,AEON,AEUR,AGI,AGRS,AION,ALGO,AMB,AMP,AMPL,ANKR,ANT,APE,APEX,APPC,ARDR,ARG,ARK,ARN,ARNX,ARY,AST,ATLAS,ATM,ATOM,AUDR,AURY,AUTO,AVAX,AYWA,BAB,BAL,BAND,BAT,BAY,BCBC,BCC,BCD,BCH,BCIO,BCN,BCO,BCPT,BDL,BEAM,BELA,BIX,BLCN,BLK,BLOCK,BLZ,BNB,BNT,BNTY,BOOTY,BOS,BPT,BQ,BRD,BSD,BSV,BTC,BTCD,BTCH,BTCP,BTCZ,BTDX,BTG,BTM,BTS,BTT,BTX,BURST,BZE,CALL,CC,CDN,CDT,CENZ,CHAIN,CHAT,CHIPS,CHSB,CHZ,CIX,CLAM,CLOAK,CMM,CMT,CND,CNX,CNY,COB,COLX,COMP,COQUI,CRED,CRPT,CRV,CRW,CS,CTR,CTXC,CVC,D,DAI,DASH,DAT,DATA,DBC,DCN,DCR,DEEZ,DENT,DEW,DGB,DGD,DLT,DNT,DOCK,DOGE,DOT,DRGN,DROP,DTA,DTH,DTR,EBST,ECA,EDG,EDO,EDOGE,ELA,ELEC,ELF,ELIX,ELLA,EMB,EMC,EMC2,ENG,ENJ,ENTRP,EON,EOP,EOS,EQLI,EQUA,ETC,ETH,ETHOS,ETN,ETP,EUR,EVX,EXMO,EXP,FAIR,FCT,FIDA,FIL,FJC,FLDC,FLO,FLUX,FSN,FTC,FUEL,FUN,GAME,GAS,GBP,GBX,GBYTE,GENERIC,GIN,GLXT,GMR,GMT,GNO,GNT,GOLD,GRC,GRIN,GRS,GRT,GSC,GTO,GUP,GUSD,GVT,GXS,GZR,HIGHT,HNS,HODL,HOT,HPB,HSR,HT,HTML,HUC,HUSD,HUSH,ICN,ICP,ICX,IGNIS,ILK,INK,INS,ION,IOP,IOST,IOTX,IQ,ITC,JNT,JPY,KCS,KIN,KLOWN,KMD,KNC,KRB,KSM,LBC,LEND,LEO,LINK,LKK,LOOM,LPT,LRC,LSK,LTC,LUN,MAID,MANA,MATIC,MAX,MCAP,MCO,MDA,MDS,MED,MEETONE,MFT,MIOTA,MITH,MKR,MLN,MNX,MNZ,MOAC,MOD,MONA,MSR,MTH,MTL,MUSIC,MZC,NANO,NAS,NAV,NCASH,NDZ,NEBL,NEO,NEOS,NEU,NEXO,NGC,NIO,NKN,NLC2,NLG,NMC,NMR,NPXS,NTBC,NULS,NXS,NXT,OAX,OK,OMG,OMNI,ONE,ONG,ONT,OOT,OST,OX,OXT,OXY,PART,PASC,PASL,PAX,PAXG,PAY,PAYX,PINK,PIRL,PIVX,PLR,POA,POE,POLIS,POLY,POT,POWR,PPC,PPP,PPT,PRE,PRL,PUNGO,PURA,QASH,QIWI,QLC,QNT,QRL,QSP,QTUM,R,RADS,RAP,RAY,RCN,RDD,RDN,REN,REP,REPV2,REQ,RHOC,RIC,RISE,RLC,RPX,RUB,RVN,RYO,SAFE,SAFEMOON,SAI,SALT,SAN,SAND,SBD,SBERBANK,SC,SER,SHIFT,SIB,SIN,SKL,SKY,SLR,SLS,SMART,SNGLS,SNM,SNT,SNX,SOC,SOL,SPACEHBIT,SPANK,SPHTX,SRN,STAK,START,STEEM,STORJ,STORM,STOX,STQ,STRAT,STX,SUB,SUMO,SUSHI,SYS,TAAS,TAU,TBX,TEL,TEN,TERN,TGCH,THETA,TIX,TKN,TKS,TNB,TNC,TNT,TOMO,TPAY,TRIG,TRTL,TRX,TUSD,TZC,UBQ,UMA,UNI,UNITY,USD,USDC,USDT,UTK,VERI,VET,VIA,VIB,VIBE,VIVO,VRC,VRSC,VTC,VTHO,WABI,WAN,WAVES,WAX,WBTC,WGR,WICC,WINGS,WPR,WTC,X,XAS,XBC,XBP,XBY,XCP,XDN,XEM,XIN,XLM,XMCC,XMG,XMO,XMR,XMY,XP,XPA,XPM,XPR,XRP,XSG,XTZ,XUC,XVC,XVG,XZC,YFI,YOYOW,ZCL,ZEC,ZEL,ZEN,ZEST,ZIL,ZILLA,ZRX'.split(','));

// Round coin logo (CC0 cryptocurrency-icons) with a coloured letter-badge fallback.
export function symbolLogo(s, cls = '') {
  const base = s.base || s.symbol;
  const badge = () => el('span', { class: 'sym-badge ' + cls, style: { background: badgeColor(base) } }, base.replace(/^[0-9]+/, '')[0] || base[0]);
  if (METAL_COLORS[base]) return el('span', { class: 'sym-badge metal ' + cls, style: { background: METAL_COLORS[base] } }, base[1] + base[2].toLowerCase());
  const icon = base === 'MATIC' || base === 'POL' ? 'MATIC' : base;
  if (COIN_ICONS.has(icon)) {
    const img = el('img', { class: 'sym-badge coin ' + cls, src: `img/coins/${icon.toLowerCase()}.svg`, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => img.replaceWith(badge()));
    return img;
  }
  return badge();
}
export const quoteCurrency = (s) => s.quote || 'USDT';
export const exchangeName = (s) => EXCHANGES[s.exchange]?.name || s.exchange;
