// Sweet Bunny · funciona sem internet
const V='sb-v1';
const SHELL=['./','./index.html','./sync.js','./firebase.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const guarda=(req,res)=>{if(res&&res.ok){const c=res.clone();caches.open(V).then(x=>x.put(req,c))}return res};
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;
  if(u.origin===location.origin){
    // páginas e código do app: tenta a internet primeiro (para pegar atualizações) e usa a cópia guardada sem internet
    e.respondWith(fetch(r).then(x=>guarda(r,x)).catch(()=>caches.match(r).then(x=>x||caches.match('./index.html'))));return}
  if(/^(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)$/.test(u.host))
    e.respondWith(caches.match(r).then(x=>x||fetch(r).then(y=>guarda(r,y))));
});
