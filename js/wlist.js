// Watchlist helpers shared by the desktop panel and the mobile Watchlist page:
//  - multiple named lists (the active list's sections live in app.panels.wl)
//  - "Add to…" picker that asks which list / section a symbol goes to
//  - animated drag-to-reorder within a section or into another section
import { el, store } from './util.js';
import { findSymbol, symbolLogo } from './symbols.js';
import { dialog, toast } from './ui.js';
import { I } from './icons.js';

export function wlState() {
  const st = store.get('wlLists', null);
  return st && st.lists?.length ? st : { active: 'main', lists: [{ id: 'main', name: 'Watchlist' }] };
}

// every list with its sections (live array for the active one)
export function allLists(app) {
  const st = wlState();
  return st.lists.map((l) => ({ id: l.id, name: l.name, active: l.id === st.active, data: l.id === st.active ? app.panels.wl : (l.data || []) }));
}

// symbols of the active list, top section to last, in order
export function activeListSymbols(app) {
  const out = [];
  for (const sec of app.panels.wl || []) for (const id of sec.items) if (!out.includes(id) && findSymbol(id)) out.push(id);
  return out;
}

function addTo(app, listId, secIdx, id) {
  const st = wlState();
  const active = listId === st.active;
  const data = active ? app.panels.wl : (st.lists.find((l) => l.id === listId).data ||= [{ name: 'MY LIST', open: true, items: [] }]);
  if (!data.length) data.push({ name: 'MY LIST', open: true, items: [] });
  const sec = data[Math.min(secIdx, data.length - 1)];
  for (const s of data) s.items = s.items.filter((x) => x !== id); // one entry per list: moves it if it was elsewhere
  sec.items.push(id); sec.open = true;
  if (active) app.panels.saveWl(); else store.set('wlLists', st);
  app.panels.renderWatchlist?.();
  app.emit('watchlist');
  return sec;
}

// Ask which list/section to add the symbol to (adds straight away when there is only one place)
export function pickAndAdd(app, id, done) {
  const s = findSymbol(id); if (!s) return;
  const lists = allLists(app);
  const targets = lists.flatMap((l) => (l.data.length ? l.data : [{ name: 'MY LIST', items: [] }]).map((sec, si) => ({ l, sec, si })));
  const finish = (l, sec, si) => {
    const added = addTo(app, l.id, si, id);
    toast(`${s.symbol} added to ${lists.length > 1 ? l.name + ' › ' : ''}${titleCase(added.name)}`, 'success', 2200);
    done?.();
  };
  if (targets.length === 1) { finish(targets[0].l, targets[0].sec, 0); return; }
  const body = el('div', { class: 'wlp' });
  let d;
  for (const l of lists) {
    if (lists.length > 1) body.append(el('div', { class: 'wlp-list' }, el('span', { html: I.watchlist || I.menu }), el('b', {}, l.name), l.active ? el('span', { class: 'wlp-cur' }, 'current') : ''));
    const secs = l.data.length ? l.data : [{ name: 'MY LIST', items: [] }];
    secs.forEach((sec, si) => {
      const has = sec.items.includes(id);
      body.append(el('button', { class: 'wlp-sec' + (has ? ' has' : ''), onclick: () => { d.close(); if (!has) finish(l, sec, si); else done?.(); } },
        el('span', { class: 'wlp-name' }, titleCase(sec.name)),
        el('span', { class: 'wlp-n' }, has ? '✓ Added' : `${sec.items.length}`)));
    });
  }
  d = dialog({ title: el('span', { class: 'wlp-title' }, symbolLogo(s, 'sm'), `Add ${s.symbol} to…`), body, width: 380, cls: 'wlp-dlg' });
}

export const titleCase = (s) => s.charAt(0) + s.slice(1).toLowerCase();

/* ---------------------------------------------------------------- drag to reorder */
let sorting = false;
export const isSorting = () => sorting;

// box: container with section headers [data-wl-sec] and rows [data-wl-item] (data-sec, data-id), in document order.
// Touch: long-press a row, then drag. Mouse: press and drag vertically.
// onMove(fromSec, id, toSec, afterId|null) commits; onHold(row, event) runs on a long-press without dragging.
export function sortable(box, { onMove, onHold }) {
  let st = null, timer = null;
  const scroller = (() => { for (let n = box; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n; } return box; })();

  const begin = (item, e) => {
    sorting = true;
    const seq = [...box.querySelectorAll('[data-wl-sec],[data-wl-item]')].filter((n) => n !== item && n.offsetParent);
    const sc0 = scroller.scrollTop;
    const ir = item.getBoundingClientRect();
    st = {
      item, pid: e.pointerId, y0: e.clientY, sc0, moved: false, k: 0,
      h: ir.height, top: ir.top + sc0,
      seq: seq.map((n) => { const r = n.getBoundingClientRect(); return { n, top: r.top + sc0, h: r.height, hdr: n.hasAttribute('data-wl-sec') }; }),
    };
    st.orig = st.seq.filter((x) => x.top < st.top).length; // slot the row came from
    st.k = st.orig;
    item.classList.add('wl-lift');
    for (const x of st.seq) x.n.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)';
    try { navigator.vibrate?.(10); } catch { /* */ }
    try { item.setPointerCapture(e.pointerId); } catch { /* */ }
    tick();
  };
  const layout = (y) => {
    const scY = scroller.scrollTop - st.sc0, dy = y - st.y0 + scY;
    if (Math.abs(dy) > 4) st.moved = true;
    st.item.style.transform = `translateY(${dy}px) scale(1.02)`;
    const center = st.top + st.h / 2 + dy;
    let k = st.seq.filter((x) => x.top + x.h / 2 < center).length;
    k = Math.max(1, k); // never above the first section header
    if (k !== st.k) {
      st.k = k;
      st.seq.forEach((x, i) => {
        const shift = k <= st.orig ? (i >= k && i < st.orig ? st.h : 0) : (i >= st.orig && i < k ? -st.h : 0);
        x.n.style.transform = shift ? `translateY(${shift}px)` : '';
      });
      for (const x of st.seq) if (x.hdr) x.n.classList.toggle('wl-drop-into', false);
      const hdr = [...st.seq.slice(0, k)].reverse().find((x) => x.hdr); hdr?.n.classList.add('wl-drop-into');
    }
  };
  let lastY = 0, raf = 0;
  const tick = () => {
    if (!st) return;
    const r = scroller.getBoundingClientRect(), edge = 48;
    const v = lastY && lastY < r.top + edge ? -(r.top + edge - lastY) / 4 : lastY > r.bottom - edge ? (lastY - (r.bottom - edge)) / 4 : 0;
    if (v) { scroller.scrollTop += v; layout(lastY); }
    raf = requestAnimationFrame(tick);
  };
  const end = (cancel) => {
    cancelAnimationFrame(raf);
    const s = st; st = null;
    if (!s) return;
    const { item, k, orig } = s;
    const target = !cancel && s.moved ? (k <= orig ? s.seq[k].top : s.seq[k - 1].top + s.seq[k - 1].h - s.h) : s.top;
    item.style.transition = 'transform .18s ease-out';
    item.style.transform = `translateY(${target - s.top - (scroller.scrollTop - s.sc0)}px)`;
    setTimeout(() => {
      for (const x of s.seq) { x.n.style.transition = ''; x.n.style.transform = ''; x.n.classList.remove('wl-drop-into'); }
      item.classList.remove('wl-lift'); item.style.transition = ''; item.style.transform = '';
      setTimeout(() => { sorting = false; }, 30);
      if (cancel || !s.moved || k === orig) return;
      const before = s.seq.slice(0, k);
      const hdr = [...before].reverse().find((x) => x.hdr);
      const prev = before[before.length - 1];
      onMove(+item.dataset.sec, item.dataset.id, +hdr.n.dataset.sec, prev && !prev.hdr ? prev.n.dataset.id : null);
    }, 190);
    box._suppressClick = true; setTimeout(() => { box._suppressClick = false; }, 300);
    if (!s.moved && !cancel && s.touch) onHold?.(item, s.ev);
  };

  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || st) return;
    const item = e.target.closest('[data-wl-item]'); if (!item || !box.contains(item) || e.target.closest('button')) return;
    const touch = e.pointerType !== 'mouse', x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
    lastY = y0;
    const cleanup = () => { clearTimeout(timer); box.removeEventListener('pointermove', pre); box.removeEventListener('pointerup', cleanup); box.removeEventListener('pointercancel', cleanup); };
    const pre = (ev) => {
      if (ev.pointerId !== pid) return;
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (touch) { if (Math.hypot(dx, dy) > 8) cleanup(); return; } // finger moved: it's a scroll or swipe
      if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) { cleanup(); begin(item, ev); st.y0 = y0; layout(ev.clientY); }
      else if (Math.abs(dx) > 6) cleanup();
    };
    box.addEventListener('pointermove', pre); box.addEventListener('pointerup', cleanup); box.addEventListener('pointercancel', cleanup);
    if (touch) timer = setTimeout(() => { cleanup(); begin(item, e); st.touch = true; st.ev = { clientX: x0, clientY: y0, preventDefault() {} }; }, 380);
  });
  box.addEventListener('pointermove', (e) => { if (st && e.pointerId === st.pid) { lastY = e.clientY; layout(e.clientY); } });
  box.addEventListener('pointerup', (e) => { if (st && e.pointerId === st.pid) end(false); });
  box.addEventListener('pointercancel', (e) => { if (st && e.pointerId === st.pid) end(true); });
  // while dragging: no page scrolling, no long-press menu, no click on release
  box.addEventListener('touchmove', (e) => { if (st) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', (e) => { if (st || box._suppressClick) { e.preventDefault(); e.stopPropagation(); } }, true);
  box.addEventListener('click', (e) => { if (box._suppressClick) { e.preventDefault(); e.stopPropagation(); } }, true);
}

// move a symbol inside the active list (after `afterId`, or to the top of the section when null)
export function moveInList(app, fromSec, id, toSec, afterId) {
  const wl = app.panels.wl, from = wl[fromSec], to = wl[toSec]; if (!from || !to) return;
  from.items = from.items.filter((x) => x !== id);
  const i = afterId ? to.items.indexOf(afterId) + 1 : 0;
  to.items.splice(Math.max(0, i), 0, id);
  app.panels.saveWl();
}
