import { kv } from '@vercel/kv';
export default async function handler(req,res){
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'method not allowed'});
 const endpoint=req.body?.endpoint;if(typeof endpoint!=='string'||!endpoint.startsWith('https://'))return res.status(400).json({ok:false,error:'valid endpoint required'});
 await kv.hdel('qc:prayer-users',endpoint);await kv.hdel('qc:subscriptions',endpoint);return res.status(200).json({ok:true});
}
