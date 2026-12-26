// Only cache the offline notice. Account data, photos and the app stay network-only.
const offline='/offline.html'
self.addEventListener('install', e=>e.waitUntil(caches.open('cinema-offline-v1').then(c=>c.add(offline))))
self.addEventListener('fetch',e=>{
 if(e.request.mode==='navigate' && new URL(e.request.url).origin===location.origin)
 e.respondWith(fetch(e.request).catch(()=>caches.match(offline)))
})
