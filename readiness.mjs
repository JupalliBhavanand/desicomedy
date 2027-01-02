const e=process.env
// A copied homepage URL may include a trailing slash. Keep the strict origin check below.
if(e.SITE_URL)e.SITE_URL=e.SITE_URL.trim().replace(/\/+$/,'')
if(e.VERCEL_ENV==='production'&&e.VERCEL_PROJECT_PRODUCTION_URL&&(!e.SITE_URL||e.SITE_URL==='https://tickets.example.com')){
 e.SITE_URL='https://'+e.VERCEL_PROJECT_PRODUCTION_URL
}
export const issues=[]
const check=(ok,msg)=>{if(!ok)issues.push(msg);return ok}
const address=v=>/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v||'')&&!/@(.+\.)?example\.(com|org|net)$|\.(test|local|invalid)$/i.test(v)
const site=check(URL.canParse(e.SITE_URL)&&new URL(e.SITE_URL).origin===e.SITE_URL&&/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(e.SITE_URL)&&address('admin@'+new URL(e.SITE_URL).hostname),'Set SITE_URL to the public HTTPS origin without a trailing slash.')
const adminEmail=check(address(e.ADMIN_EMAIL),'Set ADMIN_EMAIL.')
check(!e.NOTIFY_EMAIL||address(e.NOTIFY_EMAIL),'Check NOTIFY_EMAIL.')
const pass=e.ADMIN_PASSWORD||''
const password=check([...pass.trim()].length>=8&&/\p{Lu}/u.test(pass)&&/\p{Nd}/u.test(pass)&&/[\p{P}\p{S}]/u.test(pass),'ADMIN_PASSWORD needs 8 or more characters, an uppercase letter, a number and a special symbol.')
const supa=check(/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(e.SUPABASE_URL)&&/^(sb_secret_|eyJ)/.test(e.SUPABASE_SECRET),'Set SUPABASE_URL and SUPABASE_SECRET for the hosted production database.')
async function get(url,headers){
 const r=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)})
 if(!r.ok)throw Error('HTTP '+r.status)
 return r.json()
}
async function probe(label,fn){
 try{await fn()}catch(err){issues.push(label+' could not be verified ('+(/^HTTP \d+$/.test(err.message)?err.message:err.cause?.code||'connection or response error')+').')}
}
let calendarOK=false,requestsOK=false,throttleOK=false
await Promise.all([
 supa&&probe('Supabase services',async()=>{
  const key=e.SUPABASE_SECRET
  const headers={apikey:key,...(key.startsWith('ey')?{Authorization:'Bearer '+key}:{})}
  const read=p=>get(e.SUPABASE_URL+'/rest/v1/'+p,headers)
  await Promise.all([
   probe('Calendar',async()=>{await read('event_calendar?select=id,released,remaining,sold,info&info->>production=eq.true&limit=0');calendarOK=true}),
   probe('Requests',async()=>{await read('event_requests?select=id,status&limit=0');requestsOK=true}),
   probe('Database functions',async()=>{
    const schema=await read('')
    throttleOK=!!schema.paths?.['/rpc/allow_request']?.post
    for(const name of ['allow_request'])check(schema.paths?.['/rpc/'+name]?.post,'Missing Supabase RPC '+name)
   })
  ])
 }),
])
export const services={
 requestConfigured:site&&supa,
 calendar:site&&calendarOK,
 requests:site&&requestsOK&&throttleOK,
 admin:site&&calendarOK&&throttleOK&&adminEmail&&password
}
for(const issue of issues)console.error('-',issue)
if(issues.length){
 console.error('Some services are unavailable. Correct the settings and restart.')
 if(import.meta.main)process.exitCode=1
}else console.log('Live configuration checks passed.')
