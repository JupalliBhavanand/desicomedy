import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {randomUUID} from 'node:crypto'
const site='https://tickets.fixture.org',key=randomUUID().replaceAll('-','')
Object.assign(process.env,{VERCEL:'1',SITE_URL:site,ADMIN_EMAIL:'admin@fixture.org',ADMIN_PASSWORD:key+'A!2',FROM_EMAIL:'tickets@fixture.org',SUPABASE_URL:'https://checkout-fixture.supabase.co',SUPABASE_SECRET:'sb_secret_'+key})
let show={id:randomUUID(),title:'Test',venue:'Venue',zone:'UTC',starts:new Date(Date.now()+86400000).toISOString(),capacity:42,cents:500,released:10,remaining:10,sold:0,info:{production:true}}
global.fetch=async(url,opt)=>{
 const json=x=>Response.json(x)
 if(url.includes('limit=0'))return json([])
 if(url.endsWith('/rest/v1/'))return json({paths:Object.fromEntries(['allow_request','reserve','settle','claim_mail'].map(k=>['/rpc/'+k,{post:{}}]))})
 if(url.endsWith('/shows'))return json([JSON.parse(opt.body)])
 if(url.includes('event_calendar?'))return json([show])
 if(url.includes('rpc/allow_request'))return json(true)
 if(url.includes('/shows?')){
  assert.ok(url.includes('id=eq.'+show.id)&&url.includes('info->>revision=')&&url.includes('released=eq.10'))
  if(opt.method==='PATCH')return json([Object.assign(show,JSON.parse(opt.body))])
 }
 throw Error(url)
}
const {handle}=await import('./server.mjs')
let cookie=''
async function api(action,fields,status){
 let result
 const req=Object.assign(Readable.from([JSON.stringify(fields)]),{method:action==='shows'?'GET':'POST',url:action.startsWith('admin/')||['shows','book'].includes(action)?'/api/'+action:'/api/admin/'+action,headers:{host:new URL(site).host,'content-type':'application/json',origin:site,cookie},socket:{remoteAddress:'127.0.0.1'}})
 const res={statusCode:200,setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},end(data){result=JSON.parse(data)}}
 await handle(req,res)
 assert.equal(res.statusCode,status,JSON.stringify(result))
 return result
}
const edit={...show,title:'Changed',ticketUrl:'https://tickets.provider.org/event?a=1&b=2',revision:null}
await api('delete-show',edit,401)
await api('login',{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},200)
await api('update-show',{...edit,ticketUrl:'javascript:alert(1)'},400)
await api('show',{...edit,ticketUrl:site},400)
await api('show',edit,200)
await api('update-show',edit,200)
assert.equal(show.title,'Changed')
assert.equal((await api('shows',{},200)).shows[0].info.ticketUrl,edit.ticketUrl)
await api('delete-show',edit,409)
edit.revision=show.info.revision
for(const [sold,remaining] of [[0,9],[1,9],[0,10]]){
 show.sold=sold
 show.remaining=remaining
 edit.revision=show.info.revision
 await api('delete-show',edit,200)
 assert.equal(show.info.archived,true)
 assert.equal(show.info.production,true)
 assert.equal(show.sold,sold)
 assert.equal(show.remaining,remaining)
 assert.equal((await api('shows',{},200)).shows.length,0)
 assert.equal((await api('dashboard',{},200)).shows.length,1)
 await api('book',{id:show.id,buyerName:'Test',phone:'5555555555',email:'test@fixture.org',cents:500},410)
 edit.revision=show.info.revision
 await api('update-show',edit,409)
 await api('restore-show',edit,200)
 assert.equal((await api('shows',{},200)).shows.length,1)
}
console.log('PASS edits, stale revisions, archiving, preserved bookings, closed sales and restore')
