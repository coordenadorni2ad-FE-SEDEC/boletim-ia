// Piloto: mesmo domínio do app de produção (coordenadorni2ad-fe-sedec.github.io), então
// só apaga caches com o prefixo deste app. Nunca toca no cache "mobop-…" da produção.
const P='boletimia-',C=P+'v30',F=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','logo-defesacivil.png','favicon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith(P)&&x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith(new URL(self.registration.scope).pathname))||u.pathname.includes('/painel/'))return;e.respondWith(caches.match(e.request,{ignoreSearch:true,cacheName:C}).then(r=>{const net=fetch(e.request).then(res=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(C).then(c=>c.put(e.request,cp))}return res}).catch(()=>r);return r||net}))});
