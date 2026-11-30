// Protected diagnostic endpoint. Tests scheduler arithmetic only; it does not send push.
import { circularDelta, prayerMinute, validTimeZone, validateSettings } from './prayer-scheduler.js';
export default async function handler(req,res){
 const secret=req.headers['x-cron-secret']||req.headers.authorization?.replace(/^Bearer /,'');if(!process.env.CRON_SECRET||secret!==process.env.CRON_SECRET)return res.status(401).json({ok:false});
 const tests=[
  ['minute conversion',prayerMinute(5.5)===330],
  ['minute rounding',prayerMinute(5+59.6/60)===360],
  ['offset midnight wrap',((prayerMinute(23.9)+20)%1440)===14],
  ['due minute',circularDelta(300,300)===0],
  ['two minute grace',circularDelta(302,300)===2],
  ['late rejected',circularDelta(303,300)===3],
  ['previous-minute not due',circularDelta(299,300)===-1],
  ['midnight delta',circularDelta(1,1439)===2],
  ['timezone valid',validTimeZone('Africa/Johannesburg')],
  ['timezone invalid',!validTimeZone('Not/AZone')],
  ['coordinates valid',validateSettings({lat:-33.9,lng:18.4})],
  ['coordinates invalid',!validateSettings({lat:999,lng:0})]
 ];const failures=tests.filter(x=>!x[1]);return res.status(failures.length?500:200).json({ok:!failures.length,total:tests.length,passed:tests.length-failures.length,failed:failures.map(x=>x[0]),results:tests.map(x=>({test:x[0],passed:x[1]}))});
}
