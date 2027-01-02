import {randomUUID,createHmac} from 'node:crypto'

const fields={name:100,email:254,phone:35,city:160,date:10,notes:1200}
const variants={
 mic:{performance:60,experience:60,profile:500},
 private:{occasion:100,time:5,guests:6,venue:220,budget:80}
}
function validate(b,fail){
 const details={}
 for(const [key,max] of Object.entries({...fields,...variants[b.kind]})){
  const text=typeof b[key]==='string'?b[key].trim():''
  const optional=['notes','profile','venue','budget'].includes(key)||(b.kind==='mic'&&key==='date')
  if((!optional&&!text)||text.length>max)fail('Please check the '+key+' field.')
  if(text)details[key]=text
 }
 if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(details.email))fail('Enter a valid email.')
 if(!/^[+() .\d-]+$/.test(details.phone)||!/^\d{7,15}$/.test(details.phone.replace(/\D/g,'')))fail('Enter a valid phone number.')
 if(details.date){
  const date=new Date(details.date+'T00:00:00Z')
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date())
  if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==details.date||details.date<today)fail('Choose today or a future date.')
 }
 if(b.kind==='private'&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(details.time)||!/^\d{1,6}$/.test(details.guests)||Number(details.guests)<1))fail('Check start time and guest count.')
 if(details.profile&&!URL.canParse(details.profile))fail('Enter a valid profile URL.')
 if(details.profile&&!/^https?:\/\//i.test(details.profile))fail('Use an HTTP or HTTPS profile link.')
 return details
}

export async function requests(path,b,{db,fail,checkId}){
 // The existing inbox accepts two physical kinds. Isolate community rows by
 // a server-assigned channel and exclude them from private event queries.
 const community=['newsletter','giveaway'].includes(b.kind)
 if(path==='join'){
  if(!community)fail('Choose a valid form.')
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():''
  if(email.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))fail('Enter a valid email address.')
  const details={channel:b.kind,email}
  if(b.kind==='giveaway'){
   const name=typeof b.name==='string'?b.name.trim().replace(/\s+/g,' '):''
   const phone=typeof b.phone==='string'?b.phone.trim():''
   if(!/^\p{L}[\p{L}\p{M} .'\u2019-]{0,99}$/u.test(name))fail('Enter your name.')
   if(phone.length>35||!/^\+?[() .\d-]+$/.test(phone)||!/^\d{7,15}$/.test(phone.replace(/\D/g,'')))fail('Enter a valid mobile number.')
   const parts=name.split(' ')
   Object.assign(details,{name,phone,display:parts[0]+(parts.length>1?' '+Array.from(parts.at(-1))[0]+'.':'')})
  }
  // Atomic duplicate protection without exposing a subscriber lookup.
  const hex=createHmac('sha256',process.env.SUPABASE_SECRET).update('community-v1:'+b.kind+':'+email).digest('hex')
  const id=[hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-')
  try{
   const [saved]=await db('event_requests',{id,kind:'private',details,status:'New'})
   if(saved?.id!==id)fail('Could not confirm your submission. Try again.',503)
  }catch(e){if(e.status!==409||e.message!=='Already registered')throw e}
  return {ok:true}
 }
 if(path==='winners'){
  const rows=await db('event_requests?kind=eq.private&details->>channel=eq.giveaway&details->>deletedAt=is.null&status=eq.Confirmed&select=display:details->>display&order=created.desc')
  return {winners:rows.map(row=>row.display).filter(v=>typeof v==='string'&&v.length>0)}
 }
 if(path==='status'){
  checkId(b.id)
  if(!['New','Contacted','Confirmed','Declined'].includes(b.status))fail('Invalid status')
  if(b.kind==='giveaway'&&!['Confirmed','New'].includes(b.status))fail('Invalid winner status')
  const filter=b.kind==='giveaway'?'&details->>channel=eq.giveaway':'&details->>channel=is.null'
  if(!(await db('event_requests?details->>deletedAt=is.null&id=eq.'+b.id+filter,{status:b.status},'PATCH')).length)fail('Request not found',404)
  return {ok:true}
 }
 if(!(community&&path==='list')&&!['mic','private'].includes(b.kind))fail('Choose a request type.')
 if(path==='submit'){
  const record={id:randomUUID(),kind:b.kind,details:validate(b,fail),created:new Date().toISOString(),status:'New'}
  const saved=await db('event_requests',record)
  const row=saved?.[0]
  if(row?.id!==record.id||row.kind!==record.kind||
     Object.entries(record.details).some(([key,value])=>row.details?.[key]!==value)){
   fail('Unable to confirm the saved request. Please contact the box office before retrying.',503)
  }
  return {reference:row.id}
 }
 const offset=b.offset??0
 if(!Number.isSafeInteger(offset)||offset<0)fail('Invalid page')
 const filter=community?'private&details->>channel=eq.'+b.kind:b.kind+'&details->>channel=is.null'
 const rows=await db('event_requests?details->>deletedAt=is.null&kind=eq.'+filter+'&order=created.desc,id.desc&limit=21&offset='+offset)
 return {rows:rows.slice(0,20),more:rows.length>20}
}
