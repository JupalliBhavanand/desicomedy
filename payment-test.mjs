// Verify the replacement ticketing flow and public forms with an isolated inbox.
import './manage-test.mjs'
import {requests} from './requests.mjs'
import assert from 'node:assert/strict'
const rows=[]
function fail(msg,status){throw Object.assign(Error(msg),{status})}
const db=async(path,body,method)=>{
 if(path==='event_requests'){
  if(rows.some(r=>r.id===body.id))fail('Already registered',409)
  rows.push(body)
  return [body]
 }
 if(method==='PATCH')return rows.filter(r=>path.includes(r.id)&&path.includes('channel=eq.'+r.details.channel)).map(r=>Object.assign(r,body))
 if(path.includes('select=display:'))return rows.filter(r=>r.status==='Confirmed').map(r=>({display:r.details.display}))
 return rows.filter(r=>path.includes('channel=eq.'+r.details.channel))
}
const run=(action,b)=>requests(action,b,{db,fail,checkId:id=>assert.ok(id)})
const entry={kind:'giveaway',name:'Ravi Kumar',phone:'+1 555 555 0101',email:'test@fixture.org'}
await assert.rejects(run('join',{...entry,phone:'123'}))
await assert.rejects(run('join',{...entry,email:'invalid'}))
await run('join',entry)
await run('join',entry)
await run('join',{kind:'newsletter',email:entry.email})
assert.equal(rows.length,2)
assert.equal((await run('list',{kind:'newsletter'})).rows.length,1)
assert.equal((await run('list',{kind:'private'})).rows.length,0)
assert.deepEqual(await run('winners',{}),{winners:[]})
await run('status',{kind:'giveaway',id:rows[0].id,status:'Confirmed'})
assert.deepEqual(await run('winners',{}),{winners:['Ravi K.']})
await run('status',{kind:'giveaway',id:rows[0].id,status:'New'})
assert.deepEqual(await run('winners',{}),{winners:[]})
console.log('PASS duplicate entries, validation, list separation, winner privacy and removal')
