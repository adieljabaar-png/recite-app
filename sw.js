// Public key only (safe to publish). It must match VAPID_PUBLIC_KEY in index.html and in Vercel.
const VAPID_PUBLIC_KEY='BHpU2OJZjHoYab_-F8I369UTsJjx9ArleSiggsdQ2dcch4mTQFQLTEvanyto6J5f8xFh-tshGyGsJNiDj9xy1aE';

// Start using a new version of this file straight away.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

// Only open pages on this site. Anything else goes to the app's home page.
function safeUrl(raw){
 const home=new URL('./',self.registration.scope).href;
 try{const url=new URL(String(raw||'./'),home);return url.origin===self.location.origin?url.href:home;}
 catch(_){return home;}
}

self.addEventListener('push',event=>{
 let data={};try{data=event.data?event.data.json():{};}catch(_){if(event.data)data={body:event.data.text()};}
 if(!data||typeof data!=='object')data={};
 const title=String(data.title||'Recite Prayer Reminder').slice(0,120);
 const body=String(data.body||'Prayer time has arrived.').slice(0,300);
 const opts={body,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:String(data.tag||('prayer-'+Date.now())).slice(0,120),renotify:false,data:{url:safeUrl(data.url),prayer:data.prayer||null}};
 
 // 🔔 PLAY DOORBELL CHIME (Works on Android & Desktop)
 try {
   // Reliable Google doorbell sound URL
   const chimeAudio = new Audio('https://actions.google.com/sounds/v1/alarms/doorbell_chime.ogg');
   
   // Play the audio
   chimeAudio.play().catch(err => console.warn('[SW] Chime playback blocked by browser:', err));
 } catch (error) {
   console.error('[SW] Audio initialization failed:', error);
 }

 // Show the notification
 event.waitUntil(self.registration.showNotification(title,opts));
});

self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=safeUrl(event.notification.data?.url);
 const home=safeUrl('./');
 event.waitUntil((async()=>{
  const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const open=list.find(c=>c.url===target)||(target===home?list.find(c=>c.url.startsWith(home)):null);
  if(open)return open.focus();
  if(list[0]){
   try{const moved=await list[0].navigate(target);if(moved)return moved.focus();}catch(_){}
  }
  return self.clients.openWindow(target);
 })());
});

// The browser replaced or dropped the subscription: save a new one on the server.
// Prayer settings are sent again the next time the app opens.
self.addEventListener('pushsubscriptionchange',event=>{
 event.waitUntil((async()=>{
  const sub=event.newSubscription||await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:VAPID_PUBLIC_KEY});
  const res=await fetch('/api/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:sub.toJSON()})});
  if(!res.ok)throw new Error('HTTP '+res.status);
 })().catch(err=>console.warn('[SW] subscription renewal failed:',err)));
});