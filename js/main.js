// Entry point: boots the app and the mobile UI
import { app } from './app.js';
import { initMobile } from './mobile.js';
import { $ } from './util.js';

initMobile(app);
// close the drawing-tools drawer when tapping the chart on mobile
$('#chartsWrap').addEventListener('pointerdown', () => { if (document.body.classList.contains('lt-open') && !app.tool) document.body.classList.remove('lt-open'); });

// installable app (Chrome "Install app" / "Add to Home screen")
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const reg = () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
  // main.js is loaded late by the cache-busting loader, so the load event may already have fired
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; app.emit('installable', true); });
window.addEventListener('appinstalled', () => { window.__installPrompt = null; app.emit('installable', false); });
