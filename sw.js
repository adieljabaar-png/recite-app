self.addEventListener('push',event=>{
 let data={};try{data=event.data?event.data.json():{};}catch(_){if(event.data)data={body:event.data.text()};}
 const title=String(data.title||'Recite Prayer Reminder').slice(0,120);
 const body=String(data.body||'Prayer time has arrived.').slice(0,300);
 const rawUrl=data.url||'/';const safeUrl=(typeof rawUrl==='string'&&rawUrl.startsWith('/')&&!rawUrl.startsWith('//'))?rawUrl:'/';
 const opts={body,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:String(data.tag||('prayer-'+Date.now())).slice(0,120),renotify:false,data:{url:safeUrl,prayer:data.prayer||null}};
 event.waitUntil(self.registration.showNotification(title,opts));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const url=event.notification.data?.url||'/';
 event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  for(const c of list){if('focus' in c){if('navigate' in c)c.navigate(url);return c.focus();}}
  return clients.openWindow(url);
 }));
});
