import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {randomUUID} from 'node:crypto'
const site='https://tickets.fixture.org',key=randomUUID().replaceAll('-','')
Object.assign(process.env,{VERCEL:'1',SITE_URL:site,ADMIN_EMAIL:'admin@fixture.org',ADMIN_PASSWORD:key+'A!2',FROM_EMAIL:'tickets@fixture.org',SUPABASE_URL:'https://checkout-fixture.supabase.co',SUPABASE_SECRET:'sb_secret_'+key,STRIPE_SECRET:'sk_live_'+key,STRIPE_WEBHOOK_SECRET:'whsec_'+key,RESEND_KEY:'re_'+key})
let show={id:randomUUID(),title:'Test',venue:'Venue',zone:'UTC',starts:new Date(Date.now()+86400000).toISOString(),capacity:42,cents:500,released:10,remaining:10,sold:0,info:{production:true}}
let history=false
global.fetch=async(url,opt)=>{
 const json=x=>Response.json(x)
 if(url.includes('limit=0'))return json([])
 if(url.endsWith('/rest/v1/'))return json({paths:Object.fromEntries(['allow_request','reserve','settle','claim_mail'].map(k=>['/rpc/'+k,{post:{}}]))})
 if(url.includes('/account'))return json({charges_enabled:true})
 if(url.includes('webhook_endpoints'))return json({data:[{url:site+'/api/stripe/webhook',status:'enabled',enabled_events:['*'],livemode:true}]})
 if(url.includes('resend.com/domains'))return json({data:[{name:'fixture.org',status:'verified'}]})
 if(url.includes('event_calendar?'))return json([show])
 if(url.includes('rpc/allow_request'))return json(true)
 if(url.includes('/shows?')){
  assert.ok(url.includes('id=eq.'+show.id)&&url.includes('info->>revision=')&&url.includes('released=eq.10'))
  if(opt.method==='PATCH')return json([Object.assign(show,JSON.parse(opt.body))])
  if(opt.method==='DELETE'){
   if(history)return Response.json({code:'23503'},{status:409})
   const row=show;show=null;return json([row])
  }
 }
 throw Error(url)
}
const {handle}=await import('./server.mjs')
let cookie=''
async function api(action,fields,status){
 let result
 const req=Object.assign(Readable.from([JSON.stringify(fields)]),{method:'POST',url:'/api/admin/'+action,headers:{host:new URL(site).host,'content-type':'application/json',origin:site,cookie},socket:{remoteAddress:'127.0.0.1'}})
 const res={statusCode:200,setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},end(data){result=JSON.parse(data)}}
 await handle(req,res)
 assert.equal(res.statusCode,status,JSON.stringify(result))
}
const edit={...show,title:'Changed',revision:null}
await api('delete-show',edit,401)
await api('login',{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},200)
await api('update-show',{...edit,capacity:9},400)
await api('update-show',{...edit,cents:1000},409)
await api('update-show',edit,200)
assert.equal(show.title,'Changed')
await api('delete-show',edit,409)
edit.revision=show.info.revision
show.remaining=9
await api('delete-show',edit,409)
show.sold=1
await api('delete-show',edit,409)
show.sold=0;show.remaining=10;history=true
await api('delete-show',edit,409)
history=false
await api('delete-show',edit,200)
assert.equal(show,null)
console.log('PASS show edits, authentication, inventory limits, stale revisions, reservations, paid and historical bookings, deletion')
