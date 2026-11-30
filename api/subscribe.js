import { kv } from '@vercel/kv';
const allowedMethods=['Egypt','MWL','ISNA','Makkah','Karachi','Dubai','Kuwait','Qatar','Singapore','Turkey','Tehran','Jafari'];
const prayers=['fajr','sunrise','dhuhr','asr','maghrib','isha'];
function validTimeZone(tz){try{new Intl.DateTimeFormat('en',{timeZone:tz}).format();return true;}catch{return false;}}
export default async function handler(req,res){
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'method not allowed'});
 const body=req.body||{},sub=body.subscription||body;if(!sub?.endpoint||!sub?.keys?.p256dh||!sub?.keys?.auth)return res.status(400).json({ok:false,error:'valid push subscription required'});
 const settings=body.prayerSettings||{};
 if(typeof settings.lat!=='number'||settings.lat<-90||settings.lat>90||typeof settings.lng!=='number'||settings.lng<-180||settings.lng>180)return res.status(400).json({ok:false,error:'valid coordinates required'});
 if(settings.method&&!allowedMethods.includes(settings.method))return res.status(400).json({ok:false,error:'invalid calculation method'});
 const tz=body.timezone||'UTC';if(!validTimeZone(tz))return res.status(400).json({ok:false,error:'invalid timezone'});
 const offsets={};for(const p of prayers){const n=Number(settings.offsets?.[p]||0);if(!Number.isFinite(n)||n<-59||n>59)return res.status(400).json({ok:false,error:`invalid offset: ${p}`});offsets[p]=Math.trunc(n);}
 const alarms={};for(const p of prayers)alarms[p]=!!settings.alarms?.[p];
 const clean={city:String(settings.city||'').slice(0,120),lat:settings.lat,lng:settings.lng,method:settings.method||'Egypt',asr:settings.asr==='Hanafi'?'Hanafi':'Standard',offsets,alarms,sound:String(settings.sound||'beep').slice(0,30)};
 const key=sub.endpoint;await kv.hset('qc:subscriptions',{[key]:sub});await kv.hset('qc:prayer-users',{[key]:JSON.stringify({subscription:sub,settings:clean,timezone:tz,updatedAt:Date.now()})});
 return res.status(200).json({ok:true});
}
