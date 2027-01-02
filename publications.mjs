import {randomUUID} from 'node:crypto'

// Dedicated channels in the existing access-controlled JSON inbox.
export async function publications(action,b,{db,fail,checkId}){
 const type=b.type
 if(!['issue','album','winner'].includes(type))fail('Unknown publication type.')
 const channel='post_'+type
 const filter='event_requests?details->>deletedAt=is.null&kind=eq.private&details->>channel=eq.'+channel
 const draw='event_requests?details->>deletedAt=is.null&kind=eq.private&details->>channel=eq.giveaway'
 const imageBase=process.env.SUPABASE_URL+'/storage/v1/object/public/dcl-event-images/'
 if(action==='feed'){
  const rows=await db(filter+'&status=eq.Confirmed&select=details&order=details->>published.desc')
  const items=rows.map(({details:d})=>({title:d.title,body:d.body,images:d.images,date:d.published}))
  if(type==='winner'){
   const winners=await db(draw+'&status=eq.Confirmed&select=display:details->>display,photo:details->>photo,award:details->>award,published:details->>published,created&order=created.desc')
   for(const w of winners)if(w.display)items.push({title:w.display,body:w.award||'',images:w.photo?[w.photo]:[],date:w.published||w.created})
   items.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))
  }
  return {items}
 }
 if(action==='list'){
  const rows=await db(filter+'&select=id,status,details&order=created.desc')
  if(type==='winner'){
   const entries=await db(draw+'&status=eq.Confirmed&select=id,status,details&order=created.desc')
   for(const {id,status,details:d} of entries)rows.push({id,status,linked:true,details:{title:d.display,images:d.photo?[d.photo]:[],body:d.award||'',revision:d.revision}})
  }
  return {rows}
 }
 const live=b.live
 if(typeof live!=='boolean')fail('Select a publication status.')
 const {images=[]}=b
 if(!Array.isArray(images)||images.length>(type==='album'?100:1)||images.some(url=>typeof url!=='string'||!url.startsWith(imageBase)||!/^[0-9a-f-]{36}\.jpg$/.test(url.slice(imageBase.length))))fail('Use uploaded studio photos.')
 const title=typeof b.title==='string'?b.title.trim():''
 const body=typeof b.body==='string'?b.body.trim():''
 if(!title||title.length>150||body.length>(type==='issue'?20000:500))fail('Check your title and text.')
 if(live&&type==='issue'&&!body)fail('Write the newsletter before publishing.')
 if(live&&type==='album'&&!images.length)fail('Add at least one photo before publishing.')
 if(type==='winner'&&live&&images.length&&b.permission!==true)fail('Confirm permission to publish the photo.')
 const status=live?'Confirmed':'New'
 const now=new Date().toISOString()
 if(type==='winner'&&b.entry){
  checkId(b.entry)
  const path=draw+'&id=eq.'+b.entry
  const [entry]=await db(path)
  if(!entry)fail('Entry not found.',404)
  const details={...entry.details,revision:randomUUID(),photo:images[0]||'',award:body,published:live?now:null}
  delete details.winnerDeletedAt
  const version=entry.details.revision
  const guard='&details->>revision='+(version?'eq.'+version:'is.null')
  if(!(await db(path+guard,{details,status},'PATCH')).length)fail('Could not update winner.',409)
  return {ok:true}
 }
 const details={channel,title,body,images,revision:randomUUID(),published:live?now:null}
 if(b.id){
  checkId(b.id);checkId(b.revision)
  const path=filter+'&id=eq.'+b.id+'&details->>revision=eq.'+b.revision
  if(!(await db(path,{details,status},'PATCH')).length)fail('This item changed. Refresh and try again.',409)
 }else{
  const id=randomUUID()
  const [saved]=await db('event_requests',{kind:'private',id,status,details})
  if(saved?.id!==id)fail('Could not confirm publication.',503)
 }
 return {ok:true}
}
