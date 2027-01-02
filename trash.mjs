import {randomUUID} from 'node:crypto'

const channels={issue:'post_issue',winner:'post_winner',album:'post_album',newsletter:'newsletter',giveaway:'giveaway',award:'giveaway'}
const category=row=>Object.keys(channels).find(k=>channels[k]===row.details.channel)||row.kind
const title=d=>d.title||d.name||d.email
// Never delete order rows, external bookings or shared storage objects.
export async function trash(b,{db,checkId,fail}){
 const shows='shows?info->>production=eq.true'
 if(b.action==='list'){
  const [events,entries,awards]=await Promise.all([
   db(shows+'&info->>deletedAt=not.is.null&select=id,title,starts,info'),
   db('event_requests?details->>deletedAt=not.is.null&select=id,kind,details'),
   db('event_requests?details->>channel=eq.giveaway&details->>winnerDeletedAt=not.is.null&details->>deletedAt=is.null&select=id,details')
  ])
  const rows=[
   ...events.map(s=>({id:s.id,kind:'show',title:s.title,deletedAt:s.info.deletedAt,revision:s.info.revision,archived:!!s.info.archived})),
   ...entries.map(r=>({id:r.id,kind:category(r),title:title(r.details),deletedAt:r.details.deletedAt,revision:r.details.revision})),
   ...awards.map(r=>({id:r.id,kind:'award',title:r.details.display,deletedAt:r.details.winnerDeletedAt,revision:r.details.revision}))
  ]
  return {rows:rows.sort((a,b)=>Date.parse(b.deletedAt)-Date.parse(a.deletedAt))}
 }
 const restore=b.action==='restore'
 if(!restore&&b.action!=='delete')fail('Invalid action.')
 if(typeof b.id!=='string')fail('Invalid item.')
 checkId(b.id)
 const {kind}=b
 const show=kind==='show',award=kind==='award'
 if(!show&&!['private','mic'].includes(kind)&&!Object.hasOwn(channels,kind))fail('Unknown item type.')
 const field=show?'info':'details',key=award?'winnerDeletedAt':'deletedAt'
 const typeFilter=channels[kind]?'kind=eq.private&details->>channel=eq.'+channels[kind]:'kind=eq.'+kind+'&details->>channel=is.null'
 const path=(show?shows:'event_requests?'+typeFilter)+'&id=eq.'+b.id+'&'+field+'->>'+key+'='+(restore?'not.is.null':'is.null')+(award?'&details->>deletedAt=is.null':'')
 const [row]=await db(path)
 const conflict=()=>fail('Item changed. Refresh and try again.',409)
 if(!row)conflict()
 const d={...row[field]}
 if((d.revision??null)!==(b.revision??null))conflict()
 if(d.revision)checkId(d.revision)
 let guard='&'+field+'->>revision='+(d.revision?'eq.'+d.revision:'is.null')
 if(!show)guard+='&status=eq.'+row.status
 d.revision=randomUUID()
 if(restore)delete d[key]
 else d[key]=new Date().toISOString()
 const changes={[field]:d}
 if(award){
  if(!restore&&row.status!=='Confirmed')conflict()
  changes.status=restore?'Confirmed':'New'
 }
 // Free the deterministic signup ID so a visitor can register again.
 if(kind==='newsletter'||kind==='giveaway'){
  if(restore){
   checkId(d.signupId)
   changes.id=d.signupId
   delete d.signupId
  }else{
   d.signupId=row.id
   changes.id=randomUUID()
  }
 }
 if(!(await db(path+guard,changes,'PATCH')).length)conflict()
 return {ok:true}
}
