import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {publications} from './publications.mjs'
process.env.SUPABASE_URL='https://demo.supabase.co'
const photo=()=>process.env.SUPABASE_URL+'/storage/v1/object/public/dcl-event-images/'+randomUUID()+'.jpg'
const entry=randomUUID()
const records=[{id:entry,status:'New',details:{channel:'giveaway',display:'Asha P.',email:'private@example.org',phone:'5555555555'}}]
async function db(path,data){
 if(path==='event_requests'){records.push(data);return [data]}
 const params=new URL('https://example.org/'+path).searchParams
 const results=records.filter(row=>['id','status','details->>channel','details->>revision'].every(key=>!params.has(key)||params.get(key)===(key==='details->>revision'&&!row.details.revision?'is.null':'eq.'+(key.includes('->>')?row.details[key.split('->>')[1]]:row[key]))))
 if(data)results.forEach(row=>Object.assign(row,data))
 return results.map(r=>r.details.channel==='giveaway'?{...r,...r.details}:r)
}
const run=(action,b)=>publications(action,b,{db,checkId:id=>assert.ok(id),fail:message=>{throw Error(message)}})
for(const type of ['issue','album','winner']){
 const fields={title:'Test',type,body:'Issue text',images:[photo()],permission:true,live:false}
 if(type==='album')fields.images.push(photo())
 await run('save',fields)
 assert.deepEqual((await run('feed',{type})).items,[])
 const [row]=(await run('list',{type})).rows
 Object.assign(fields,{live:true,id:row.id,revision:row.details.revision})
 await run('save',fields)
 const [item]=(await run('feed',{type})).items
 assert.deepEqual(item.images,fields.images)
 await assert.rejects(run('save',fields),/changed/)
 await run('save',{...fields,revision:row.details.revision,live:false})
 assert.deepEqual((await run('feed',{type})).items,[])
}
const winner={type:'winner',entry,images:[photo()],title:'winner',live:true}
await assert.rejects(run('save',winner),/permission/)
await run('save',{...winner,permission:true})
const [item]=(await run('feed',winner)).items
assert.equal(item.title,'Asha P.')
assert.equal(item.images[0],winner.images[0])
assert.ok(!JSON.stringify(item).includes('private@example.org')&&!JSON.stringify(item).includes('5555555555'))
await assert.rejects(run('save',{...winner,images:['https://example.org/test.jpg']}))
await assert.rejects(run('save',{type:'album',live:true,title:'Empty'}))
console.log('PASS drafts, multiple photos, publishing, stale edits, unpublishing, winner permission and privacy')
