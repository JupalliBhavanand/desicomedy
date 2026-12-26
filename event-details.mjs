import Stripe from 'stripe'
import {randomUUID} from 'node:crypto'
export function eventDetails({description='',images=[],schedule=[],poster=''},fail){
 if(!Array.isArray(images)||images.length>5||typeof description!=='string'||description.length>3000||!Array.isArray(schedule)||schedule.length>18)fail('Check the description, images and schedule.')
 const gallery=[...new Set([poster,...images].filter(Boolean))]
 if(gallery.length>5)fail('Choose up to five images.')
 for(const url of gallery){
  if(typeof url!=='string'||url.length>1500||!((URL.canParse(url)&&new URL(url).protocol==='https:')))fail('Use a secure HTTPS image URL or upload a photo.')
 }
 const items=schedule.map(entry=>{
  if(typeof entry?.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time)||typeof entry.label!=='string'||!entry.label.trim()||entry.label.length>120)fail('Enter a time and activity for each schedule item.')
  return {time:entry.time,label:entry.label.trim()}
 }).sort((a,b)=>a.time.localeCompare(b.time))
 return {poster:gallery[0]||'',info:{production:true,description:description.trim(),images:gallery,schedule:items}}
}
export async function upload(req,fail){
 if(req.headers['content-type']!=='image/jpeg')fail('Choose a valid JPEG image.')
 const chunks=[]
 let size=0
 for await(const chunk of req){
  size+=chunk.length
  if(size>2097152)fail('Image exceeds 2 MB.',413)
  chunks.push(chunk)
 }
 const bytes=Buffer.concat(chunks)
 if(req.headers['content-type']!=='image/jpeg'||bytes.length<32||bytes.readUIntBE(0,3)!==0xffd8ff||bytes.readUInt16BE(size-2)!==0xffd9)fail('Choose a valid image.')
 const file=randomUUID()+'.jpg'
 const base=process.env.SUPABASE_URL+'/storage/v1/object/'
 const key=process.env.SUPABASE_SECRET
 const res=await fetch(base+'dcl-event-images/'+file,{method:'POST',headers:{apikey:key,...(key.startsWith('ey')?{Authorization:'Bearer '+key}:{}),'Content-Type':'image/jpeg','Cache-Control':'max-age=31536000'},body:bytes,signal:AbortSignal.timeout(30000)})
 if(!res.ok)fail('Upload failed. Check the Supabase event image bucket.',503)
 return {url:base+'public/dcl-event-images/'+file}
}
export function verifyEvent(raw,header,secret,fail){
 if(!secret)fail('Webhook not configured',503)
 try{return Stripe.webhooks.constructEvent(raw,header,secret,300)}catch{fail('Invalid webhook signature or timestamp')}
}
