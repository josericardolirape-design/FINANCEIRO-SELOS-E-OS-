export async function registerAppOffline() {
  if (!('serviceWorker' in navigator)) return;
  const hostname=window.location.hostname.toLowerCase();
  const preview=(/\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(hostname)&&/^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(hostname.split('.')[0]??''))||/^project--.+-dev\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(hostname)||['lovableproject.com','lovableproject-dev.com','beta.lovable.dev'].some(x=>hostname===x||hostname.endsWith('.'+x));
  if(!import.meta.env.PROD||window.self!==window.top||preview||new URLSearchParams(location.search).get('sw')==='off') {
    const regs=await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.filter(r=>[r.active?.scriptURL,r.waiting?.scriptURL,r.installing?.scriptURL].some(url=>url&&new URL(url).pathname==='/sw.js')).map(r=>r.unregister()));
    return;
  }
  const registration=await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  try {
    const cache=await caches.open(`workbox-runtime-${registration.scope}`);
    if(!await cache.match(location.pathname)) await cache.add(location.pathname);
  } catch { /* Offline cache can be populated by subsequent navigations. */ }
}
