import assert from 'node:assert/strict'
process.env.VERCEL='1'
Object.assign(process.env,{SITE_URL:'https://example.org',SUPABASE_URL:'https://db.example.org',ADMIN_PASSWORD:'x'.repeat(40),ADMIN_EMAIL:'admin@example.org',FROM_EMAIL:'from@example.org',RESEND_KEY:'test',STRIPE_WEBHOOK_SECRET:'fixture',STRIPE_SECRET:'test',SUPABASE_SECRET:'test'})
import {createHmac} from 'node:crypto'
import {verifyEvent} from './event-details.mjs'
const raw='{"type":"checkout.session.completed"}'
const stamp=Math.floor(Date.now()/1000)
const sig='t='+stamp+',v1='+createHmac('sha256','fixture').update(stamp+'.'+raw).digest('hex')
const reject=msg=>{throw Error(msg)}
assert.equal(verifyEvent(raw,sig,'fixture',reject).type,'checkout.session.completed')
assert.throws(()=>verifyEvent(raw+' ',sig,'fixture',reject),/signature/)
assert.throws(()=>verifyEvent(raw,'t=100,v1=bad','fixture',reject),/timestamp/)
const {sync}=await import('./server.mjs')
const order={id:'test',session:'cs_live_fixture',email:'buyer@example.org',state:'held',created:new Date().toISOString()}
const show={info:{production:true},title:'Test',venue:'Test',zone:'America/Los_Angeles',starts:new Date().toISOString(),cents:500}
let payment_status='unpaid',status='open',amount_total=500
const emails=[]
let claimed=false,failOnce=false
global.fetch=async(url,opts)=>{
 if(url==='https://api.stripe.com/v1/checkout/sessions'){
  assert.equal(opts.body.get('mode'),'payment')
  assert.equal(opts.headers['Stripe-Version'],'2026-12-16.endive')
  assert.equal(opts.body.has('payment_method_types[0]'),false)
  assert.equal(opts.body.get('allowed_payment_method_types[0]'),'card')
  assert.equal(opts.body.get('metadata[buyer_name]'),'Test Buyer')
  assert.equal(opts.body.get('metadata[buyer_phone]'),'+14155550123')
  assert.equal(opts.body.get('line_items[0][quantity]'),'1')
  assert.equal(opts.body.get('line_items[0][price_data][unit_amount]'),'500')
  assert.ok(opts.body.get('line_items[0][price_data][product_data][description]').includes(show.venue))
  assert.equal(opts.headers['Idempotency-Key'],'checkout-'+order.id)
  return Response.json({id:'cs_live_fixture',mode:'payment',livemode:true,url:'https://checkout.stripe.com/test',client_reference_id:order.id,payment_status,status,amount_total,currency:'usd'})
 }
 if(url.startsWith('https://api.stripe.com/'))return Response.json({id:order.session,livemode:true,payment_intent:'pi_1',mode:'payment',customer_email:order.email,client_reference_id:order.id,payment_status,status,amount_total,currency:'usd'})
 if(url.startsWith('https://api.resend.com/')){
 if(failOnce){failOnce=false;throw Error('Temporary mail outage')}
 emails.push(JSON.parse(opts.body));return Response.json({})
 }
 if(url.endsWith('/rpc/settle')){
  const args=JSON.parse(opts.body)
  assert.equal(args.p_payment,'pi_1')
  if(order.state==='held')Object.assign(order,{state:'paid',stripe_payment:'pi_1',code:crypto.randomUUID(),ticket_show:show})
  return Response.json(order)
 }
 if(url.endsWith('/rpc/claim_mail')){
  if(claimed)return Response.json([])
  claimed=true;return Response.json([order])
 }
 if(!url.startsWith('https://db.example.org/rest/v1/orders?'))throw Error('Unexpected request')
 if(url.includes('state=eq.held')&&order.state!=='held')return Response.json([])
 Object.assign(order,JSON.parse(opts.body))
 return Response.json([order])
}
await sync({...order},show)
assert.equal(emails.length,0)
const started=await sync({...order,session:null},show,true,{name:'Test Buyer',phone:'+14155550123'})
assert.equal(started.url,'https://checkout.stripe.com/test')
console.log('PASS mocked Stripe checkout creation and webhook verification')
payment_status='paid';status='complete';amount_total=1
await assert.rejects(sync({...order},show),/mismatch/)
assert.equal(emails.length,0)
amount_total=500
await Promise.all([sync({...order},show),sync({...order},show)])
await sync({...order},show)
assert.equal(order.state,'paid')
assert.equal(emails.length,2)
assert.equal(emails[0].to,order.email)
assert.ok(emails[0].text.includes(order.code))
assert.ok(Buffer.from(emails[0].attachments[0].content,'base64').toString('ascii',0,5)==='%PDF-')
assert.equal(emails[1].to,process.env.ADMIN_EMAIL)
assert.ok(!emails[1].text.includes(order.code))
order.buyer_sent=false;failOnce=true;claimed=false
await sync({...order},show)
assert.equal(order.buyer_sent,false)
claimed=false;await sync({...order},show)
assert.equal(order.buyer_sent,true)
assert.equal(emails[2].attachments[0].content,emails[0].attachments[0].content)
console.log('PASS buyer PDF and retry after simulated mail outage')
order.state='held';payment_status='unpaid';status='expired'
await sync({...order},show)
assert.equal(order.state,'expired')
console.log('PASS simulated unpaid, wrong price, duplicate confirmation, buyer ticket, admin email, expiry')
