import { kv } from '@vercel/kv';
const allowedMethods=['Egypt','MWL','ISNA','Makkah','Karachi','Dubai','Kuwait','Qatar','Singapore','Turkey','Tehran','Jafari'];
const prayers=['fajr','sunrise','dhuhr','asr','maghrib','isha'];
function validTimeZone(tz){try{new Intl.DateTimeFormat('en',{timeZone:tz}).format();return true;}catch{return false;}}
const isCoordinate=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=max;

export default async function handler(req,res){
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'method not allowed'});
 const body=req.body||{},sub=body.subscription||body;
 if(!sub?.endpoint||!sub?.keys?.p256dh||!sub?.keys?.auth)return res.status(400).json({ok:false,error:'valid push subscription required'});
 const key=sub.endpoint;

 // 1. Save every valid subscription first. No location is needed for notifications.
 await kv.hset('qc:subscriptions',{[key]:sub});
 const done=(prayerReminders,reason)=>res.status(200).json({ok:true,prayerReminders,...(reason?{reason}:{})});

 // 2. Prayer reminders. Older apps send no settings: leave any saved reminder record as it is.
 const settings=body.prayerSettings;
 if(!settings||typeof settings!=='object')return done(false,'no prayer settings sent');
 // The app says no location is saved: remove any out-of-date reminder record.
 if(settings.lat==null&&settings.lng==null){await kv.hdel('qc:prayer-users',key);return done(false,'location not set');}
 if(!isCoordinate(settings.lat,90)||!isCoordinate(settings.lng,180))return done(false,'invalid coordinates');
 if(settings.method&&!allowedMethods.includes(settings.method))return done(false,'invalid calculation method');
 const tz=body.timezone||'UTC';if(!validTimeZone(tz))return done(false,'invalid timezone');
 const offsets={};for(const p of prayers){const n=Number(settings.offsets?.[p]||0);if(!Number.isFinite(n)||n<-59||n>59)return done(false,`invalid offset: ${p}`);offsets[p]=Math.trunc(n);}
 const alarms={};for(const p of prayers)alarms[p]=!!settings.alarms?.[p];
 const clean={city:String(settings.city||'').slice(0,120),lat:settings.lat,lng:settings.lng,method:settings.method||'Egypt',asr:settings.asr==='Hanafi'?'Hanafi':'Standard',offsets,alarms,sound:String(settings.sound||'beep').slice(0,30)};
 await kv.hset('qc:prayer-users',{[key]:JSON.stringify({subscription:sub,settings:clean,timezone:tz,updatedAt:Date.now()})});
 return done(true);
}
