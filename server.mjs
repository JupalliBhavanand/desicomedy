import {isIP} from 'node:net'
import {eventDetails,upload} from './event-details.mjs'
import {createServer} from 'node:http'
import {trash} from './trash.mjs'
import {publications} from './publications.mjs'
import {requests} from './requests.mjs'
import {randomUUID,timingSafeEqual,createHash,createHmac} from 'node:crypto'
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
 if(info.code==='23505'&&method==='PATCH'&&url.includes('/event_requests?'))fail('This email has registered again. The newer record is already active.',409)
 if(info.code==='23505'&&url.endsWith('/event_requests'))fail('Already registered',409)
 console.error(new URL(url).hostname,response.status,info.code||info.error?.code)
 fail('Service unavailable. Please try again shortly.',503)
 }
 return response.json()
}
const db=(path,body,method)=>request(env.SUPABASE_URL+'/rest/v1/'+path,{apikey:env.SUPABASE_SECRET,...(env.SUPABASE_SECRET.startsWith('ey')?{Authorization:'Bearer '+env.SUPABASE_SECRET}:{}),'Content-Type':'application/json',Prefer:'return=representation'},body&&JSON.stringify(body),method)
function ticketLink(value){
 if(value==null||value==='')return ''
 if(typeof value!=='string'||value.length>2000||!URL.canParse(value))fail('Enter the full HTTPS ticket link.')
 const u=new URL(value)
 if(u.protocol!=='https:'||u.username||u.password||!u.hostname.includes('.')||hosts.has(u.host)||['desicomedylive.com','www.desicomedylive.com','desicomedy.vercel.app'].includes(u.hostname))fail('Use an external HTTPS ticket provider link.')
 return u.href
}
function format(s){return new Date(s.starts).toLocaleString('en-US',{timeZone:s.zone,dateStyle:'full',timeStyle:'short',hour12:true})+' ('+s.zone+')'}
async function calendar(all=false){
 const rows=await db('event_calendar?info->>production=eq.true&info->>deletedAt=is.null&'+(all?'':'starts=gt.'+encodeURIComponent(new Date().toISOString())+'&')+'order=starts.asc')
 return all?rows:rows.filter(s=>!s.info?.archived)

}
function checkId(id){if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))fail('Invalid code')}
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
function limit(key,max){
 let v=limits.get(key)
 if(!v||v.until<Date.now())limits.set(key,v={until:Date.now()+60000,count:0})
 if(++v.count>max)fail('Please wait a minute before trying again.',429)
}
setInterval(()=>{for(const [k,v] of limits)if(v.until<Date.now())limits.delete(k)},60000).unref()
async function api(path,b,req,res){
 if(path.startsWith('/api/feed/')&&req.method==='GET')return publications('feed',{type:path.slice(10)},{db,fail,checkId})
 if(path==='/api/winners'&&req.method==='GET')return requests('winners',{}, {db,fail,checkId})
 if(path==='/api/shows'&&req.method==='GET'){
  const shows=calendarReady?await calendar():[]
  return {calendar:calendarReady,requests:requestsReady,shows:shows.map(({id,title,venue,zone,starts,poster,info})=>({id,title,venue,zone,starts,poster,info}))}
 }
 if(req.method!=='POST'||req.headers['content-type']!=='application/json')fail('POST JSON required')
 const ip=clientAddress(req)
 if(path==='/api/admin/login')await throttle('signin:'+ip,8)
 if(path==='/api/community'){await throttle('community:'+ip,12,600);return requests('join',b,{db,fail,checkId})}
 const requestContext={db,fail,checkId}
 if(path==='/api/requests'){
  await throttle('requests:'+ip,12)
  return requests('submit',b,requestContext)
 }
 if(path.startsWith('/api/admin/')){
 if(req.headers.origin&&req.headers.origin!=='https://'+req.headers.host)fail('Invalid origin',403)
 const result=authenticate(path,b,req,res)
 if(result)return result
 if(path==='/api/admin/trash')return trash(b,requestContext)
 if(path==='/api/admin/publications')return publications('list',b,requestContext)
 if(path==='/api/admin/publish')return publications('save',b,requestContext)
 if(path==='/api/admin/requests')return requests('list',b,requestContext)
 if(path==='/api/admin/request-status')return requests('status',b,requestContext)
 if(path==='/api/admin/dashboard')return {live:true,shows:await calendar(true)}
 if(path==='/api/admin/bookings'){
  checkId(b.id)
  const offset=b.offset??0
  if(!Number.isSafeInteger(offset)||offset<0)fail('Invalid page')
  const rows=await db('orders?session=like.cs_live_*&show_id=eq.'+b.id+'&select=email,state,created,used_at,buyer_sent&order=created.desc,id.desc&limit=51&offset='+offset)
  return {more:rows.length>50,rows:rows.slice(0,50).map(({email,state,created,used_at,buyer_sent})=>({email,state,created,used_at,buyer_sent}))}
 }
 if(['/api/admin/delete-show','/api/admin/restore-show','/api/admin/update-show'].includes(path)){
  checkId(b.id)
  const [old]=await db('event_calendar?info->>production=eq.true&info->>deletedAt=is.null&id=eq.'+b.id)
  if(!old)fail('Show no longer exists. Refresh the dashboard.',404)
  const version=old.info.revision??null
  const conflict=()=>fail('Show changed. Refresh the dashboard before trying again.',409)
  if(version!==b.revision)conflict()
  if(version!==null)checkId(version)
  const where='shows?info->>production=eq.true&info->>deletedAt=is.null&id=eq.'+old.id+'&released=eq.'+old.released+'&info->>revision='+(version?'eq.'+version:'is.null')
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
  const {title,venue,starts,zone}=b
  if(typeof title!=='string'||!title.trim()||title.length>150||typeof venue!=='string'||!venue.trim()||venue.length>190)fail('Check the show title and venue.')
  if(typeof starts!=='string'||typeof zone!=='string'||!zone||zone.length>100)fail('Check start time and time zone.')
  const changed=Date.parse(starts)!==Date.parse(old.starts)||zone!==old.zone
  if(changed&&!(Date.parse(starts)>Date.now()))fail('Choose a future start time.')
  try{format({starts,zone})}catch{fail('Invalid time zone')}
  const changes=eventDetails(b,fail)
  changes.info={...old.info,...changes.info,ticketUrl:ticketLink(b.ticketUrl),revision:randomUUID()}
  Object.assign(changes,{title:title.trim(),venue:venue.trim(),starts:new Date(starts).toISOString(),zone})
  if(!(await db(where,changes,'PATCH')).length)conflict()
  return {id:old.id}
 }
 if(path==='/api/admin/show'){
 const {title,venue,starts,zone}=b
 if(![title,venue,zone,starts].every(t=>typeof t==='string'&&t.trim()&&t.length<200)||title.length>150||venue.length>190||!(Date.parse(starts)>Date.now()))fail('Enter show details and a future start time.')
 // Legacy columns are constrained and unused for externally ticketed shows.
 const s={title:title.trim(),venue:venue.trim(),starts,zone,capacity:1,cents:50,released:0,...eventDetails(b,fail)}
 s.info.ticketUrl=ticketLink(b.ticketUrl)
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
 fail('Not found',404)
}
const types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}
// Explicit file URLs keep static assets in the traced server bundle.
const assets=new Map([
 ...['studio.html','newsletter.html','giveaway.html','community.css','community.js','publishing.js','feed.js','publishing.css'].map(n=>['/'+n,new URL('./public/'+n,import.meta.url)]),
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
 if(['/admin','/admin.html','/checkout.html','/checkout'].includes(path)){res.writeHead(302,{Location:'/index.html#shows'});res.end();return}
 if(['/api/book','/api/status','/api/admin/release','/api/stripe/webhook'].includes(path))fail('On-site ticketing has been retired.',410)
 if(path==='/readyz'){res.statusCode=ready?200:503;res.end(JSON.stringify({ready,admin:adminReady,calendar:calendarReady,requests:requestsReady}));return}
 if(path.startsWith('/api/')){
  if(local||!hosts.has(req.headers.host))fail('Check the configured site address.',503)
  if(path.startsWith('/api/admin/')){
   if(!adminReady)fail('Admin sign-in requires valid credentials and a connected event database.',503)
  }else if(['/api/requests','/api/community','/api/winners'].includes(path)){
   // A transient startup probe must not block submissions for the life of an instance.
   // The live request still has to pass the database rate limit and confirmed insert.
   if(!services.requestConfigured)fail('This deployment cannot save requests. Please open desicomedy.vercel.app and try again.',503)
  }else if(path==='/api/shows'){
   if(!calendarReady&&!requestsReady)fail('Event services are unavailable.',503)
  }
 }
 const ip=clientAddress(req)
 if(path.startsWith('/api/')&&path!=='/api/stripe/webhook')limit('api:'+ip,240)
 if(path==='/api/admin/image')limit('img:'+ip,100)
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
 if(path.startsWith('/api/')){
 let body=''
 req.setEncoding('utf8')
 for await(const chunk of req){body+=chunk;if(body.length>(path==='/api/admin/publish'?64000:['/api/admin/show','/api/admin/event-details','/api/admin/update-show'].includes(path)?24000:5000))fail('Request too large',413)}
 res.end(JSON.stringify(await api(path,body?JSON.parse(body):{},req,res)));return
 }
 // Vercel serves public/ from its CDN, outside the function filesystem.
 if(env.VERCEL&&path==='/'){
  const search=new URL(req.url,'http://localhost').search
  res.writeHead(302,{Location:'/index.html'+search})
  res.end();return
 }
 if(path==='/')path='/index.html'
 if(['/newsletter','/giveaway','/studio'].includes(path))path+='.html'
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
