import {trash} from './trash.mjs'
import {publications} from './publications.mjs'
import {requests} from './requests.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

const rows=[]
const db=async(path,body,method)=>{
 const u=new URL('https://fixture.org/'+path)
 const found=rows.filter(r=>{
  if((u.pathname==='/shows')!==!!r.info)return false
  for(const [field,filter] of u.searchParams){
   if(['select','order','limit','offset'].includes(field))continue
   const [key,sub]=field.split('->>')
   const value=sub?r[key]?.[sub]:r[key]
   if(filter==='is.null'?value!=null:filter==='not.is.null'?value==null:filter!=='eq.'+value)return false
  }
  return true
 })
 if(method==='PATCH')for(const r of found)Object.assign(r,structuredClone(body))
 return structuredClone(found)
}
const ctx={db,checkId:id=>assert.match(id,/^[0-9a-f-]{36}$/),fail:m=>{throw Error(m)}}
const list=async()=>(await trash({action:'list'},ctx)).rows
const move=(action,kind,r)=>trash({action,kind,id:r.id,revision:r.revision??r.details?.revision??r.info?.revision},ctx)
for(const kind of ['show','mic','private','giveaway','newsletter','issue','album','winner','award']){
 const post=['issue','album','winner'].includes(kind)
 const channel=post?'post_'+kind:kind==='award'?'giveaway':['mic','private'].includes(kind)?undefined:kind
 const row={id:randomUUID(),kind:kind==='mic'?'mic':'private',status:'Confirmed'}
 if(kind==='show')Object.assign(row,{title:'Show',info:{production:true,archived:true},sold:4})
 else row.details={channel,title:'Example',name:'Test',display:'Test',email:'sample@example.org',images:[]}
 rows.push(row)
 const before=structuredClone(row)
 await assert.rejects(move('delete',kind==='album'?'winner':'album',row))
 await move('delete',kind,row)
 const deleted=await list()
 assert.equal(deleted.length,1)
 assert.equal(deleted[0].kind,kind)
 await assert.rejects(move('delete',kind,before))
 if(post){
  assert.equal((await publications('feed',{type:kind},ctx)).items.length,0)
  assert.equal((await publications('list',{type:kind},ctx)).rows.length,0)
 }else if(kind!=='show'){
  assert.equal((await requests('list',{kind:kind==='award'?'giveaway':kind},ctx)).rows.length,kind==='award'?1:0)
  assert.equal((await publications('feed',{type:'winner'},ctx)).items.length,0)
 }
 if(['newsletter','giveaway'].includes(kind))assert.notEqual(row.id,before.id)
 await move('restore',kind,deleted[0])
 assert.equal((await list()).length,0)
 assert.equal(row.id,before.id)
 assert.equal(row.status,before.status)
 if(kind==='show'){assert.equal(row.sold,4);assert.equal(row.info.archived,true)}
 if(post)assert.equal((await publications('feed',{type:kind},ctx)).items.length,1)
 if(kind==='award')assert.equal((await publications('list',{type:'winner'},ctx)).rows[0].linked,true)
 rows.pop()
}
console.log('PASS delete and restore across all nine types, stale requests, correct public visibility, archived shows and linked awards')
