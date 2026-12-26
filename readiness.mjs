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
const stripe=check(/^(sk|rk)_live_[A-Za-z0-9]{16,}$/.test(e.STRIPE_SECRET),'Set STRIPE_SECRET to a live Stripe key.')
check(/^whsec_[a-zA-Z0-9_]{16,}$/.test(e.STRIPE_WEBHOOK_SECRET),'Set STRIPE_WEBHOOK_SECRET for the live endpoint.')
const sender=check(address(e.FROM_EMAIL)&&!/@resend\.dev$/i.test(e.FROM_EMAIL),'Set FROM_EMAIL to an address on your verified domain.')
const resend=check(/^re_\S{12,}$/.test(e.RESEND_KEY),'Set RESEND_KEY.')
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
   probe('Orders',()=>read('orders?select=session,stripe_payment,ticket_show,mail_after,buyer_sent,admin_sent,shows!inner(info)&shows.info->>production=eq.true&limit=0')),
   probe('Database functions',async()=>{
    const schema=await read('')
    throttleOK=!!schema.paths?.['/rpc/allow_request']?.post
    for(const name of ['reserve','claim_mail','settle','allow_request'])check(schema.paths?.['/rpc/'+name]?.post,'Missing Supabase RPC '+name)
   })
  ])
 }),
 stripe&&site&&probe('Stripe account and live webhook',async()=>{
  const read=p=>get('https://api.stripe.com/v1/'+p,{Authorization:'Bearer '+e.STRIPE_SECRET})
  const account=await read('account')
  check(account.charges_enabled===true,'Enable charges on the live Stripe account.')
  let after=''
  do{
   const page=await read('webhook_endpoints?limit=100'+after)
   if(page.data.some(h=>h.livemode===true&&h.status==='enabled'&&h.url===e.SITE_URL+'/api/stripe/webhook'&&['checkout.session.completed','checkout.session.expired'].every(t=>h.enabled_events.includes('*')||h.enabled_events.includes(t))))return
   after=page.has_more?'&starting_after='+page.data.at(-1).id:''
  }while(after)
  issues.push('Configure the live Stripe webhook at SITE_URL/api/stripe/webhook.')
 }),
 resend&&sender&&probe('Resend domain',async()=>{
  const domain=e.FROM_EMAIL.split('@')[1].toLowerCase()
  const page=await get('https://api.resend.com/domains?limit=100',{Authorization:'Bearer '+e.RESEND_KEY})
  check(page.data.some(d=>d.name===domain&&d.status==='verified'),'Verify the FROM_EMAIL domain in Resend.')
 })
])
export const services={
 requestConfigured:site&&supa,
 calendar:site&&calendarOK,
 requests:site&&requestsOK&&throttleOK,
 admin:site&&calendarOK&&throttleOK&&adminEmail&&password
}
for(const issue of issues)console.error('-',issue)
if(issues.length){
 console.error('Sales disabled. Correct the settings and restart.')
 if(import.meta.main)process.exitCode=1
}else console.log('Live configuration checks passed. Confirm the webhook signing secret separately.')
