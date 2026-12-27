import Stripe from 'stripe'
import {ticket} from './ticket.mjs'
import {isIP} from 'node:net'
import {eventDetails,upload,verifyEvent} from './event-details.mjs'
import {createServer} from 'node:http'
import {requests} from './requests.mjs'
import {randomUUID,randomInt,timingSafeEqual,createHash,createHmac} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {issues,services} from './readiness.mjs'
const env=process.env,port=Number(env.PORT||4141),root=env.SITE_URL
const local=process.argv.includes('--local')
const hosts=new Set(URL.canParse(root)?[new URL(root).host]:[])
if(env.VERCEL_ENV==='production'){
 for(const h of [env.VERCEL_URL,env.VERCEL_BRANCH_URL,env.VERCEL_PROJECT_PRODUCTION_URL,'desicomedy.vercel.app','www.desicomedylive.com','desicomedylive.com'])if(h)hosts.add(h)
}
const ready=!local&&!issues.length
if(local)console.log('Local mode serves public pages only. Transactions disabled.')
const calendarReady=!local&&services.calendar
const requestsReady=!local&&services.requests
const adminReady=!local&&services.admin
// Sign sessions across Vercel instances. Credential rotation invalidates old cookies.
function signSession(payload){
 return createHmac('sha256',env.SUPABASE_SECRET)
  .update(JSON.stringify(['dcl-admin-v1',root,env.ADMIN_EMAIL,env.ADMIN_PASSWORD,payload]))
  .digest('base64url')
}
const cookieName='__Host-dcl'
const digest=v=>createHash('sha256').update(v).digest()
function fail(message,status=400){throw Object.assign(Error(message),{status})}
function authenticate(path,b,req,res){
 const token=(req.headers.cookie||'').split(/;\s*/).find(v=>v.startsWith(cookieName+'='))?.split('=')[1]
 const cookie=(value,seconds)=>res.setHeader('Set-Cookie',cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds+'; Secure')
 if(path==='/api/admin/login'){
  limit('login:'+clientAddress(req),12)
  const pass=timingSafeEqual(digest(String(b.password||'')),digest(env.ADMIN_PASSWORD))
  if(!pass||String(b.email).trim().toLowerCase()!==env.ADMIN_EMAIL.toLowerCase())fail('Incorrect email or password.',401)
  const id=(Date.now()+28800000)+'.'+randomUUID()
  cookie(id+'.'+signSession(id),28800)
  return {ok:true}
 }
 if(path==='/api/admin/logout'){cookie('',0);return {ok:true}}
 const [expiry,id,signature,extra]=(token||'').split('.')
 if(!signature||extra!==undefined||!(Number(expiry)>Date.now())||
    !timingSafeEqual(digest(signature),digest(signSession(expiry+'.'+id))))fail('Sign in to manage shows.',401)
}
async function request(url,headers,body,method=body?'POST':'GET'){
 const response=await fetch(url,{headers,method,redirect:'error',body,signal:AbortSignal.timeout(12000)})
 if(!response.ok){
 const info=await response.json().catch(()=>({}))
 if(info.message==='Sold out'||info.message==='Closed')fail(info.message,409)
 if(new URL(url).hostname==='api.stripe.com'){
  const {type,code,param}=info.error||{}
  const ref=response.headers.get('request-id')
  console.error('Stripe checkout',response.status,{type,code,param,ref})
  const suffix=ref&&/^req_[a-zA-Z0-9]+$/.test(ref)?' Reference '+ref:''
  fail('Payment could not continue. Request a new email code or contact the box office.'+suffix,502)
 }
 console.error(new URL(url).hostname,response.status,info.code||info.error?.code)
 fail('Service unavailable. Please try again shortly.',503)
 }
 return response.json()
}
const db=(path,body,method)=>request(env.SUPABASE_URL+'/rest/v1/'+path,{apikey:env.SUPABASE_SECRET,...(env.SUPABASE_SECRET.startsWith('ey')?{Authorization:'Bearer '+env.SUPABASE_SECRET}:{}),'Content-Type':'application/json',Prefer:'return=representation'},body&&JSON.stringify(body),method)
const mail=(to,subject,text,key,attachments)=>request('https://api.resend.com/emails',{Authorization:'Bearer '+env.RESEND_KEY,'Content-Type':'application/json','Idempotency-Key':key},JSON.stringify({from:env.FROM_EMAIL,to,subject,text,attachments}))
const stripe=(path,params,key)=>request('https://api.stripe.com/v1/checkout/sessions'+path,{Authorization:'Bearer '+env.STRIPE_SECRET,'Stripe-Version':Stripe.API_VERSION,...(params?{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':key}:{})},params&&new URLSearchParams(params))
function format(s){return new Date(s.starts).toLocaleString('en-US',{timeZone:s.zone,dateStyle:'full',timeStyle:'short',hour12:true})+' ('+s.zone+')'}
async function calendar(all=false){
 const rows=await db('event_calendar?info->>production=eq.true&'+(all?'':'starts=gt.'+encodeURIComponent(new Date().toISOString())+'&')+'order=starts.asc')
 return all?rows:rows.filter(s=>!s.info?.archived)

}
function checkId(id){if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))fail('Invalid code')}
async function patch(o,values,where=''){
 return (await db('orders?id=eq.'+o.id+where,values,'PATCH'))[0]
}
const liveSession=id=>/^cs_live_[a-zA-Z0-9_]+$/.test(id)
async function deliver(order,show,contact){
 if(!liveSession(order.session)||!order.stripe_payment||order.state!=='paid')fail('Unverified payment',409)
 const [o]=await db('rpc/claim_mail',{p_order:order.id})
 if(!o)return
 const s=o.ticket_show||show
 const details=s.title+'\n'+format(s)+'\n'+s.venue+'\nUSD '+(s.cents/100).toFixed(2)
 for(const role of ['buyer','admin']){
  const field=role+'_sent'
  if(o[field])continue
  try{
   if(role==='buyer'){
    const pdf=await ticket(o,s)
    await mail(o.email,'Your ticket | '+s.title,details+'\n\nYour PDF ticket is attached. Show the QR at entry. One admission only.\nManual code: '+o.code+'\nKeep this ticket private.\n\nDesi Comedy Live','buyer-'+o.id,
     [{filename:'DesiComedy-'+o.id.slice(0,8)+'.pdf',content:pdf.toString('base64')}])
   }else {
    const buyer=contact??(await stripe('/'+o.session)).metadata
    const extra=[buyer?.buyer_name,buyer?.buyer_phone].filter(Boolean).join(' / ')
    await mail(env.NOTIFY_EMAIL||env.ADMIN_EMAIL,'Ticket sold | '+s.title,details+'\nBuyer: '+o.email+'\n'+extra+'\nOrder: '+o.id,'admin-'+o.id)
   }
   await patch(o,{[field]:true})
  }catch{
   console.error('Mail retry pending',role,o.id)
   await patch(o,{mail_after:new Date(Date.now()+Math.min(3600000,120000*2**Math.min(o.mail_attempts||1,5))).toISOString()}).catch(()=>{})
  }
 }
}
export async function sync(o,s,deferMail=false,buyer){
 if(s?.info?.production!==true||(o.session&&!liveSession(o.session)))fail('Invalid order',409)
 if(o.state==='paid'){if(!deferMail)await deliver(o,s);return o}
 if(o.state!=='held')return o
 const expires=Math.floor(Date.parse(o.created)/1000)+2040
 // Allow a margin for Stripe's 30-minute minimum. Recover lost responses before retrying.
 const age=Date.now()/1000-Date.parse(o.created)/1000
 if(!o.session&&age<300&&(!buyer||age>=210))return {state:'held'}
 if(!o.session&&age>=300){
 // Recover lost create responses before deciding whether to release stock.
 let after='',match
 do{
 const sessions=await stripe('?created[gte]='+Math.floor(Date.parse(o.created)/1000-60)+'&created[lte]='+expires+'&limit=100'+after)
 match=sessions.data.find(x=>x.livemode===true&&liveSession(x.id)&&x.client_reference_id===o.id)
 after=sessions.has_more?'&starting_after='+sessions.data.at(-1).id:''
 }while(!match&&after)
 if(!match)return patch(o,{state:'expired'},'&state=eq.held&session=is.null')
 o=await patch(o,{session:match.id},'&state=eq.held')
 if(!o)return {}
 }
 const x=o.session?await stripe('/'+o.session):await stripe('',{
 mode:'payment','line_items[0][price_data][product_data][description]':format(s)+' - '+s.venue,'allowed_payment_method_types[0]':'card',
 'metadata[buyer_name]':buyer.name,'metadata[buyer_phone]':buyer.phone,customer_email:o.email,client_reference_id:o.id,
 expires_at:String(expires),success_url:root+'/?order='+o.id,cancel_url:root+'/?cancelled=1#shows',
 'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'usd',
 'line_items[0][price_data][unit_amount]':String(s.cents),'line_items[0][price_data][product_data][name]':s.title
 },'checkout-'+o.id)
 if(!liveSession(x.id)||x.livemode!==true||x.mode!=='payment'||(o.session&&x.id!==o.session)||x.client_reference_id!==o.id||x.amount_total!==s.cents||x.currency!=='usd')fail('Order mismatch')
 if(!o.session){
  const stored=await patch(o,{session:x.id},'&state=eq.held&session=is.null')
  if(!stored){
   const [current]=await db('orders?id=eq.'+o.id+'&select=session,state')
   if(current?.session!==x.id||current.state==='expired')fail('Checkout changed. Please retry.',409)
  }
 }
 if(x.payment_status==='paid'){
 if(x.status!=='complete'||!x.payment_intent||x.mode!=='payment'||x.customer_email?.toLowerCase()!==o.email)fail('Payment verification failed',409)
 let paid=await db('rpc/settle',{p_order:o.id,p_session:x.id,p_payment:x.payment_intent,p_amount:x.amount_total,p_currency:x.currency})
 if(Array.isArray(paid))paid=paid[0]
 if(!paid||paid.state!=='paid')fail('Payment pending',503)
 if(!deferMail)await deliver(paid,s,x.metadata||{})
 return paid
 }
 if(x.status==='expired'&&x.payment_status==='unpaid')return await patch(o,{state:'expired'},'&state=eq.held&session=eq.'+x.id)
 return {state:'held',url:x.url}
}
async function reserve(s,email,buyer,retry=true){
 let o=await db('rpc/reserve',{p_show:s.id,p_email:email})
 if(Array.isArray(o))o=o[0]
 if(o.state==='paid')fail('You already have a ticket. Check your email.',409)
 const result=await sync(o,s,true,buyer)
 if(retry&&result?.state==='expired')return reserve(s,email,buyer,false)
 if(result?.state==='held'&&!result.url)fail('Your previous checkout is still being checked. Request a new code in two minutes.',409)
 if(!result?.url||new URL(result.url).origin!=='https://checkout.stripe.com')fail('Checkout closed or processing. Check your email before retrying.',409)
 return {url:result.url}

}
function clientAddress(req){
 if(env.VERCEL&&isIP(req.headers['x-vercel-forwarded-for']))return req.headers['x-vercel-forwarded-for']
 const peer=req.socket.remoteAddress
 const forwarded=req.headers['x-real-ip']
 return env.TRUSTED_PROXY_IP&&peer===env.TRUSTED_PROXY_IP&&typeof forwarded==='string'&&isIP(forwarded)?forwarded:peer
}
async function throttle(bucket,max,seconds=60){
 const ok=await db('rpc/allow_request',{p_bucket:digest(bucket).toString('hex'),p_max:max,p_seconds:seconds})
 if(ok!==true)throw Object.assign(Error('Too many requests. Please try again later.'),{status:429,retry:seconds})
}
const limits=new Map()
// A signed challenge can be verified by any instance. Attempt limits are shared in Supabase.
function proof(key,expires,nonce,pin){
 return createHmac('sha256',env.SUPABASE_SECRET).update(JSON.stringify(['email-code',key,expires,nonce,pin])).digest('base64url')
}
function limit(key,max){
 let v=limits.get(key)
 if(!v||v.until<Date.now())limits.set(key,v={until:Date.now()+60000,count:0})
 if(++v.count>max)fail('Please wait a minute before trying again.',429)
}
setInterval(()=>{for(const [k,v] of limits)if(v.until<Date.now())limits.delete(k)},60000).unref()
async function api(path,b,req,res){
 if(path==='/api/shows'&&req.method==='GET')return {live:ready,calendar:calendarReady,requests:requestsReady,shows:calendarReady?await calendar():[]}
 if(req.method!=='POST'||req.headers['content-type']!=='application/json')fail('POST JSON required')
 const ip=clientAddress(req)
 if(path==='/api/admin/login')await throttle('signin:'+ip,8)
 if(path==='/api/book'&&b.pin)await throttle('pin:'+ip,20)
 const requestContext={db,fail,checkId}
 if(path==='/api/requests'){
  await throttle('requests:'+ip,12)
  return requests('submit',b,requestContext)
 }
 if(path.startsWith('/api/admin/')){
 if(req.headers.origin&&req.headers.origin!=='https://'+req.headers.host)fail('Invalid origin',403)
 const result=authenticate(path,b,req,res)
 if(result)return result
 if(path==='/api/admin/requests')return requests('list',b,requestContext)
 if(path==='/api/admin/request-status')return requests('status',b,requestContext)
 if(path==='/api/admin/dashboard')return {live:true,checkout:ready,shows:await calendar(true)}
 if(path==='/api/admin/bookings'){
  checkId(b.id)
  const offset=b.offset??0
  if(!Number.isSafeInteger(offset)||offset<0)fail('Invalid page')
  const rows=await db('orders?session=like.cs_live_*&show_id=eq.'+b.id+'&select=email,state,created,used_at,buyer_sent&order=created.desc,id.desc&limit=51&offset='+offset)
  return {more:rows.length>50,rows:rows.slice(0,50).map(({email,state,created,used_at,buyer_sent})=>({email,state,created,used_at,buyer_sent}))}
 }
 if(path==='/api/admin/release'){
  checkId(b.id)
  const {expected,amount}=b
  const s=(await calendar()).find(s=>s.id===b.id)
  if(!s||Date.parse(s.starts)<=Date.now()+2100000)fail('Sales closed',409)
  if(s.released!==expected)fail('Inventory changed. Refresh before releasing more tickets.',409)
  if(!Number.isInteger(amount)||amount<1||expected+amount>s.capacity)fail('Check the number of tickets available to release.')
  const released=expected+amount
  if(!(await db('shows?info->>archived=is.null&id=eq.'+s.id+'&capacity=gte.'+released+'&released=eq.'+expected,{released},'PATCH')).length)fail('Inventory changed. Refresh.',409)
  return {released}
 }
 if(path==='/api/admin/event-details'){
  checkId(b.id)
  const changes=eventDetails(b,fail)
  changes.info.revision=randomUUID()
  if(!(await db('shows?info->>production=eq.true&info->>archived=is.null&id=eq.'+b.id,changes,'PATCH')).length)fail('Unknown show',404)
  return {id:b.id}
 }
 if(['/api/admin/delete-show','/api/admin/restore-show','/api/admin/update-show'].includes(path)){
  checkId(b.id)
  const [old]=await db('event_calendar?info->>production=eq.true&id=eq.'+b.id)
  if(!old)fail('Show no longer exists. Refresh the dashboard.',404)
  const version=old.info.revision??null
  const conflict=()=>fail('Show changed. Refresh the dashboard before trying again.',409)
  if(version!==b.revision||old.released!==b.released)conflict()
  if(version!==null)checkId(version)
  const where='shows?info->>production=eq.true&id=eq.'+old.id+'&released=eq.'+old.released+'&info->>revision='+(version?'eq.'+version:'is.null')
  if(path!=='/api/admin/update-show'){
   // Keep the production flag and order references for existing checkouts and check-in.
   const archived=path==='/api/admin/delete-show'
   if(Boolean(old.info.archived)===archived)conflict()
   const info={...old.info,revision:randomUUID()}
   if(archived)info.archived=true
   else delete info.archived
   if(!(await db(where,{info},'PATCH')).length)conflict()
   return {ok:true,archived}
  }
  if(old.info.archived)fail('Restore this show before editing.',409)
  const {title,venue,capacity,cents,starts,zone}=b
  if(typeof title!=='string'||!title.trim()||title.length>150||typeof venue!=='string'||!venue.trim()||venue.length>190)fail('Check the show title and venue.')
  if(!Number.isInteger(capacity)||capacity<Math.max(1,old.released)||capacity>100000)fail('Capacity must cover all released tickets.')
  if(!Number.isInteger(cents)||cents<50||cents>99999999)fail('Invalid ticket price.')
  if(old.released&&cents!==old.cents)fail('Price is locked after ticket release.',409)
  if(typeof starts!=='string'||typeof zone!=='string'||!zone||zone.length>100)fail('Check start time and time zone.')
  const changed=Date.parse(starts)!==Date.parse(old.starts)||zone!==old.zone
  if(changed&&!(Date.parse(starts)>Date.now()+2100000))fail('New start time must be over 35 minutes away.')
  try{format({starts,zone})}catch{fail('Invalid time zone')}
  const changes=eventDetails(b,fail)
  changes.info={...old.info,...changes.info,revision:randomUUID()}
  Object.assign(changes,{title:title.trim(),venue:venue.trim(),capacity,cents,starts:new Date(starts).toISOString(),zone})
  if(!(await db(where,changes,'PATCH')).length)conflict()
  return {id:old.id}
 }
 if(path==='/api/admin/show'){
 const {title,venue,starts,zone,capacity,cents,poster=''}=b
 const {released=0}=b
 if(!Number.isInteger(released)||released<0||released>capacity)fail('Initial release must be within venue capacity.')
 const s={title,venue,starts,zone,capacity,cents,released,...eventDetails(b,fail)}
 if(![title,venue,zone,starts].every(t=>typeof t==='string'&&t.trim()&&t.length<200)||!Number.isInteger(capacity)||capacity<1||capacity>100000||!Number.isInteger(cents)||cents<50||cents>99999999||!(Date.parse(starts)>Date.now()+2100000))fail('Check show details. Start time must be over 35 minutes away.')
 try{format(s)}catch{fail('Invalid time zone')}
 s.starts=new Date(starts).toISOString()
 s.id=randomUUID()
 await db('shows',s)
 return {ok:true,id:s.id}
 }
 if(path==='/api/admin/check'){
 checkId(b.code);checkId(b.id)
 const [o]=await db('orders?session=like.cs_live_*&show_id=eq.'+b.id+'&code=eq.'+b.code+'&state=eq.paid&used_at=is.null',{used_at:new Date()},'PATCH')
 if(o)return {email:o.email}
 fail('Wrong show, invalid code or already checked in.',409)
 }
 }
 if(path==='/api/status'){
 checkId(b.id);limit('order'+b.id,15)
 const [o]=await db('orders?id=eq.'+b.id+'&session=like.cs_live_*&select=state,buyer_sent')
 return {paid:o?.state==='paid',sent:o?.buyer_sent}
 }
 if(path==='/api/book'){
 checkId(b.id)
 const email=String(b.email).trim().toLowerCase()
 if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)||email.length>254)fail('Enter a valid email')
 const name=typeof b.buyerName==='string'?b.buyerName.trim():''
 const phone=typeof b.phone==='string'?b.phone.trim():''
 if(!/\p{L}/u.test(name)||name.length>100||/\p{Cc}/u.test(name))fail('Enter your full name.')
 if(!/^\+?[0-9 ().-]{7,32}$/.test(phone)||!/^\d{7,15}$/.test(phone.replace(/\D/g,'')))fail('Enter a valid phone number with 7 to 15 digits.')
 limit('book'+ip,40)
 const s=(await calendar()).find(x=>x.id===b.id)
 if(!s||!s.released||Date.parse(s.starts)<=Date.now()+2100000)fail('Sales closed',409)
 if(b.cents!==s.cents)fail('The price changed. Refresh checkout before continuing.',409)
 const key=digest(JSON.stringify([email,s.id,s.cents,name,phone])).toString('hex')
 if(!b.pin){
 await throttle('mail:'+ip,12);await throttle('verify:'+email,2);await throttle('hour:'+email,8,3600)
 const pin=String(randomInt(100000,1000000))
 const expires=String(Date.now()+600000),nonce=randomUUID()
 await mail(email,'Confirm your Desi Comedy Live email','Your verification code is '+pin+'. Valid for 10 minutes. Ignore if you did not request it.',randomUUID())
 return {verify:true,challenge:[expires,nonce,proof(key,expires,nonce,pin)].join('.')}
 }
 const [expires,nonce,mac,extra]=String(b.challenge||'').split('.')
 if(!/^\d{13}$/.test(expires)||Number(expires)<=Date.now()||!nonce||!mac||extra!==undefined||!/^\d{6}$/.test(b.pin))fail('Request a new verification code.')
 await throttle('challenge:'+key+nonce,5,600)
 if(!timingSafeEqual(digest(mac),digest(proof(key,expires,nonce,String(b.pin)))))fail('Check the code or request a new one.')
 await throttle('redeem:'+key+nonce,1,600)
 return reserve(s,email,{name,phone})
 }
 fail('Not found',404)
}
let busy=false
async function reconcile(){
 if(busy)return
 busy=true
 try{
 const orders=[]
 let cursor=''
 do{
 const page=await db('orders?shows.info->>production=eq.true&or=(state.eq.held,and(state.eq.paid,mail_after.lte.'+encodeURIComponent(new Date().toISOString())+',or(buyer_sent.eq.false,admin_sent.eq.false)))&select=*,shows!inner(*)&order=id.asc&limit=250'+cursor)
 orders.push(...page)
 cursor=page.length===250?'&id=gt.'+page.at(-1).id:''
 }while(cursor)
 for(let i=0;i<orders.length;i+=6)await Promise.allSettled(orders.slice(i,i+6).map(o=>sync(o,o.shows).catch(()=>console.error('Retry',o.id))))
 }finally{busy=false}
}
if(ready&&!env.VERCEL)setInterval(()=>reconcile().catch(()=>console.error('Reconciliation failed')),15000)
const types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}
// Explicit file URLs keep static assets in the traced server bundle.
const assets=new Map([
 ['/checkout.html',new URL('./public/checkout.html',import.meta.url)],
 ['/checkout.js',new URL('./public/checkout.js',import.meta.url)],
 ['/admin.css',new URL('./public/admin.css',import.meta.url)],
 ['/admin.html',new URL('./public/admin.html',import.meta.url)],
 ['/admin.js',new URL('./public/admin.js',import.meta.url)],
 ['/app.js',new URL('./public/app.js',import.meta.url)],
 ['/assets.json',new URL('./public/assets.json',import.meta.url)],
 ['/grain.svg',new URL('./public/grain.svg',import.meta.url)],
 ['/index.html',new URL('./public/index.html',import.meta.url)],
 ['/mic.svg',new URL('./public/mic.svg',import.meta.url)],
 ['/scanner.js',new URL('./public/scanner.js',import.meta.url)],
 ['/shows.css',new URL('./public/shows.css',import.meta.url)],
 ['/style.css',new URL('./public/style.css',import.meta.url)],
])
export async function handle(req,res){
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','application/json')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()')
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
 try{
 let path=new URL(req.url,'http://localhost').pathname
 if(path==='/readyz'){res.statusCode=ready?200:503;res.end(JSON.stringify({ready,admin:adminReady,calendar:calendarReady,requests:requestsReady}));return}
 if(path.startsWith('/api/')){
  if(local||!hosts.has(req.headers.host))fail('Check the configured site address.',503)
  if(path.startsWith('/api/admin/')){
   if(!adminReady)fail('Admin sign-in requires valid credentials and a connected event database.',503)
  }else if(path==='/api/requests'){
   // A transient startup probe must not block submissions for the life of an instance.
   // The live request still has to pass the database rate limit and confirmed insert.
   if(!services.requestConfigured)fail('This deployment cannot save requests. Please open desicomedy.vercel.app and try again.',503)
  }else if(path==='/api/shows'){
   if(!calendarReady&&!requestsReady)fail('Event services are unavailable.',503)
  }else if(!ready)fail('Ticket checkout is temporarily unavailable.',503)
 }
 const ip=clientAddress(req)
 if(path.startsWith('/api/')&&path!=='/api/stripe/webhook')limit('api:'+ip,240)
 if(path==='/api/admin/image')limit('img:'+ip,25)
 if(path==='/api/shows'&&req.method==='GET')limit('calendar:'+ip,60)
 if(path==='/api/status')limit('status:'+ip,50)
 if(path==='/logo.png'){
  res.setHeader('Content-Type','image/png')
  res.end(readFileSync(new URL('./public/logo.png',import.meta.url)));return
 }
 if(path==='/jsqr.js'){
  res.setHeader('Content-Type','text/javascript')
  res.setHeader('Cache-Control','public,max-age=86400')
  res.end(readFileSync(new URL('./node_modules/jsqr/dist/jsQR.js',import.meta.url)));return
 }
 if(path==='/api/admin/image'){
  if(req.method!=='POST'||(req.headers.origin&&req.headers.origin!=='https://'+req.headers.host))fail('Invalid request',403)
  authenticate(path,{},req,res)
  res.end(JSON.stringify(await upload(req,fail)));return
 }
 if(path==='/api/stripe/webhook'&&req.method==='POST'){
  let raw=''
  req.setEncoding('utf8')
  for await(const chunk of req){raw+=chunk;if(raw.length>262144)fail('Too large',413)}
  const event=verifyEvent(raw,req.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET,fail)
  if(['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded'].includes(event.type)){
   const session=event.data.object
   if(event.livemode===true&&session.livemode===true&&liveSession(session.id)){
    const [order]=await db('orders?session=eq.'+session.id+'&select=*,shows(*)')
    if(order&&order.id===session.client_reference_id&&order.state!=='expired'){
     const result=await sync(order,order.shows,!env.VERCEL)
     if(env.VERCEL&&result.state==='paid'){
      const [receipt]=await db('orders?id=eq.'+order.id+'&select=buyer_sent,admin_sent')
      if(!receipt?.buyer_sent||!receipt.admin_sent)fail('Delivery pending',503)
     }
    }
   }
  }
  res.end('{"received":true}');return
 }
 if(path.startsWith('/api/')){
 let body=''
 req.setEncoding('utf8')
 for await(const chunk of req){body+=chunk;if(body.length>(['/api/admin/show','/api/admin/event-details','/api/admin/update-show'].includes(path)?24000:5000))fail('Request too large',413)}
 res.end(JSON.stringify(await api(path,body?JSON.parse(body):{},req,res)));return
 }
 // Vercel serves public/ from its CDN, outside the function filesystem.
 if(env.VERCEL&&(path==='/'||path==='/admin')){
  const search=new URL(req.url,'http://localhost').search
  res.writeHead(302,{Location:(path==='/'?'/index.html':'/admin.html')+search})
  res.end();return
 }
 if(path==='/')path='/index.html'
 if(path==='/admin')path='/admin.html'
 if(/^\/live-\d{1,2}\.jpg$/.test(path)){
  res.setHeader('Content-Type','image/jpeg')
  res.end(readFileSync(new URL('./public'+path,import.meta.url)));return
 }
 const type=types[path.split('.').pop()]
 if(!type||!assets.has(path))fail('Not found',404)
 res.setHeader('Content-Type',type+'; charset=utf-8')
 if(!path.endsWith('html'))res.setHeader('Cache-Control','public,max-age=300')
 res.end(readFileSync(assets.get(path)))
 }catch(e){if(e.status===429)res.setHeader('Retry-After',String(e.retry||60));res.statusCode=e instanceof SyntaxError?400:e.status||500;res.end(JSON.stringify({error:e.status?e.message:'Please try again.'}))}
}
export default handle
if(!env.VERCEL)createServer({requestTimeout:30000,headersTimeout:12000},handle).listen(port,local?'127.0.0.1':'0.0.0.0',()=>console.log(local?'http://127.0.0.1:'+port:('Listening on port '+port)))
