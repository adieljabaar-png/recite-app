import webpush from 'web-push';
import { kv } from '@vercel/kv';
import { computePrayerTimes } from '../lib/prayer-times.js';

const PRAYERS=['fajr','sunrise','dhuhr','asr','maghrib','isha'];
const LABELS={fajr:'Fajr',sunrise:'Sunrise',dhuhr:'Zohr',asr:'Asr',maghrib:'Maghrib',isha:'Isha'};
const GRACE_MINUTES=2; // tolerate cron delays without sending stale reminders
const DEDUPE_SECONDS=8*24*3600;
const validTimeZone = tz => { try { new Intl.DateTimeFormat('en',{timeZone:tz}).format(); return true; } catch { return false; } };
function localParts(date,tz){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);return Object.fromEntries(parts.filter(p=>['year','month','day','hour','minute'].includes(p.type)).map(p=>[p.type,+p.value]));}
function offsetMinutes(date,tz){const p=localParts(date,tz);const asUtc=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute);return Math.round((asUtc-date.getTime())/60000);}
function dateKey(p){return `${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}`;}
function prayerMinute(value){if(!Number.isFinite(value))return null;let h=Math.floor(value),m=Math.round((value-h)*60);if(m===60){m=0;h++;}return ((h*60+m)%1440+1440)%1440;}
function circularDelta(a,b){return ((a-b+720)%1440+1440)%1440-720;}
function validateSettings(s){return s&&typeof s.lat==='number'&&s.lat>=-90&&s.lat<=90&&typeof s.lng==='number'&&s.lng>=-180&&s.lng<=180;}
async function deleteUser(endpoint){await kv.hdel('qc:prayer-users',endpoint);await kv.hdel('qc:subscriptions',endpoint);}
export default async function handler(req,res){
 if(req.method!=='GET'&&req.method!=='POST')return res.status(405).json({ok:false,error:'method not allowed'});
 const secret=req.headers['x-cron-secret']||req.headers.authorization?.replace(/^Bearer /,'');
 if(!process.env.CRON_SECRET||secret!==process.env.CRON_SECRET)return res.status(401).json({ok:false,error:'unauthorized'});
 if(!process.env.VAPID_SUBJECT||!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY)return res.status(503).json({ok:false,error:'push configuration missing'});
 webpush.setVapidDetails(process.env.VAPID_SUBJECT,process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
 const users=await kv.hgetall('qc:prayer-users')||{},now=new Date(),sent=[],skipped=[],errors=[];
 for(const [endpoint,raw] of Object.entries(users)){
  let u;try{u=typeof raw==='string'?JSON.parse(raw):raw;}catch{errors.push({endpoint:'redacted',error:'invalid stored record'});continue;}
  try{
   const s=u?.settings||{},tz=validTimeZone(u?.timezone)?u.timezone:'UTC';if(!validateSettings(s)){skipped.push('invalid coordinates');continue;}
   const lp=localParts(now,tz),keyDate=dateKey(lp),utcDate=new Date(Date.UTC(lp.year,lp.month-1,lp.day));
   const tzOffset=offsetMinutes(now,tz)/60;
   const times=computePrayerTimes(utcDate,s.lat,s.lng,s.method||'Egypt',s.asr||'Standard',tzOffset);
   const currentMinute=lp.hour*60+lp.minute;
   for(const prayer of PRAYERS){
    if(!(s.alarms||{})[prayer])continue;
    const base=prayerMinute(times[prayer]);if(base===null)continue;
    const due=((base+(Number((s.offsets||{})[prayer])||0)%1440)+1440)%1440;
    const delta=circularDelta(currentMinute,due);if(delta<0||delta>GRACE_MINUTES)continue;
    const dedupe=`qc:prayer-sent:${encodeURIComponent(endpoint)}:${keyDate}:${prayer}`;
    // Claim before send to prevent overlapping cron invocations from double-sending.
    const claim=await kv.set(dedupe,'sending',{nx:true,ex:DEDUPE_SECONDS});if(!claim)continue;
    try{
     await webpush.sendNotification(u.subscription,JSON.stringify({
        title:`It's time for ${LABELS[prayer]}`,
        body:`${LABELS[prayer]} prayer time has arrived.`,
        url:'/',
        tag:`${keyDate}-${prayer}`,
        prayer,
        sound: 'default' // 👈 Forces iOS to play the standard system ding
     }));
     await kv.set(dedupe,'sent',{ex:DEDUPE_SECONDS});sent.push({prayer,date:keyDate});
    }catch(e){await kv.del(dedupe);const code=e?.statusCode;if(code===404||code===410){await deleteUser(endpoint);skipped.push('expired subscription removed');}else errors.push({endpoint:'redacted',prayer,error:String(e?.message||e)});}
   }
  }catch(e){errors.push({endpoint:'redacted',error:String(e?.message||e)});}
 }
 return res.status(200).json({ok:errors.length===0,users:Object.keys(users).length,sent:sent.length,skipped:skipped.length,errors:errors.length,details:sent,diagnostics:errors});
}
export {localParts,offsetMinutes,prayerMinute,circularDelta,validTimeZone,validateSettings};