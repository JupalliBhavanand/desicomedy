import {mountScanner,stopScanner} from './scanner.js'
const $=id=>document.getElementById(id)
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const money=cents=>(cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'})
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
$('zone').textContent=zone+' · at least 35 minutes from now'
let shows=[],revision=0,archived=false
function signedIn(ok){
 $('login').hidden=ok
 $('desk').hidden=$('logout').hidden=!ok
 if(!ok){
  archived=false;revision++;inbox('shows');shows=[];$('editor').close();$('event').replaceChildren();$('details').replaceChildren()
  $('login').reset();$('create').reset();$('notice').textContent=''
 }
}
async function call(path,body={}){
 const response=await fetch('/api/admin/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const out=await response.json()
 if(response.status===401)signedIn(false)
 if(!response.ok)throw Error(out.error)
 return out
}
function notify(text){$('notice').textContent=text}
async function run(button,action){
 button.disabled=true;notify('');$('error').textContent=''
 try{await action()}catch(e){$($('editor').open?'error':'notice').textContent=e.message}
 finally{button.disabled=false}
}
function submit(id,action){
 const form=$(id)
 form.onsubmit=e=>{
  e.preventDefault()
  run(form.querySelector('button[type=submit],button:not([type])'),()=>action(Object.fromEntries(new FormData(form))))
 }
}
function stamp(s,time){return new Date(time).toLocaleString('en-US',{timeZone:s.zone,dateStyle:'medium',timeStyle:'short',hour12:true})}
async function dashboard(selected=$('event').value){
 const out=await call('dashboard')
 if(out.live!==true)throw Error('Live dashboard unavailable')
 shows=out.shows.filter(s=>Boolean(s.info?.archived)===archived)
 $('archiveToggle').textContent=archived?'Back to active shows':'Archived shows ('+out.shows.filter(s=>s.info?.archived).length+')'
 signedIn(true)
 $('mode').textContent=out.checkout===false?'Event management is available. Ticket checkout is paused.':'Live inventory · Times are shown in the show’s time zone.'
 $('event').replaceChildren(...shows.map(s=>new Option(s.title+' · '+stamp(s,s.starts),s.id)))
 if(!shows.length)$('event').add(new Option('No shows yet',''))
 $('event').value=shows.find(s=>s.id===selected)?.id||shows.find(s=>Date.parse(s.starts)>Date.now())?.id||shows.at(-1)?.id||''
 await details()
}
async function details(){
 stopScanner()
 const current=++revision
 const s=shows.find(s=>s.id===$('event').value)
 if(archived)$('mode').textContent='Archived shows are hidden from customers. Existing tickets and check-in stay valid.'
 if(!s&&archived){$('details').textContent='No archived shows.';return}
 if(!s){$('details').innerHTML='<div class="empty">Use New show to publish your first event.</div>';return}
 const left=s.capacity-s.released
 const closed=archived||Date.parse(s.starts)<=Date.now()+2100000
 const totals=[['Capacity',s.capacity],['Released',s.released],['Available',s.remaining],['Sold',s.sold],['Gross sales',money(s.sold*s.cents)]]
 $('details').innerHTML='<h3>'+esc(s.title)+'</h3><p>'+esc(s.venue)+' · '+esc(stamp(s,s.starts))+' ('+esc(s.zone)+') · '+money(s.cents)+'</p>'+
 '<div class="metrics">'+totals.map(([label,value])=>'<div>'+label+'<strong>'+value+'</strong></div>').join('')+'</div>'+
 '<div class="pair"><section class="box"><h3>Release tickets</h3>'+
 (closed?'<p>Sales closed.</p>':left?'<form id="release"><label>Quantity · '+left+' unreleased<input type="number" name="amount" min="1" max="'+left+'" required></label><button class="btn hot">Release now</button></form>':'<p>All tickets released.</p>')+
 '</section><section class="box"><h3>Guest check-in</h3><form id="check"><label>Single-use code<input name="code" required autocomplete="off"></label><button class="btn black">Admit once</button></form></section></div>'+
 '<section class="box"><h3>Bookings</h3><div id="records">Loading…</div></section>'
 const editButton=document.createElement('button')
 editButton.className='btn black';editButton.textContent='Edit show'
 editButton.onclick=()=>editor(s)
 const remove=document.createElement('button')
 remove.className='btn hot';remove.textContent=archived?'Restore show':'Delete show'
 remove.onclick=()=>{
  const restore=archived
  const message=restore?'Restore this show and reopen eligible sales?':'Remove this show from sale and move it to Archived shows? Existing tickets and open checkouts remain valid. No refunds or emails will be sent.'
  if(!confirm(s.title+' - '+stamp(s,s.starts)+'\n\n'+message))return
  run(remove,async()=>{
   await call(restore?'restore-show':'delete-show',{id:s.id,revision:s.info?.revision??null,released:s.released})
   archived=false
   await dashboard(restore?s.id:'');notify((restore?'Restored ':'Moved to Archived shows: ')+s.title)
  })
 }
 const actions=document.createElement('p')
 if(!archived)actions.append(editButton,' ')
 actions.append(remove)
 $('details').querySelector('.metrics').before(actions)
 if($('release'))submit('release',async f=>{
  const amount=Number(f.amount)
  await call('release',{id:s.id,expected:s.released,amount})
  await dashboard(s.id);notify(amount+' released for '+s.title)
 })
 mountScanner($('check'),notify)
 submit('check',async f=>{
  stopScanner()
  const o=await call('check',{id:s.id,code:f.code.trim().toLowerCase()})
  await dashboard(s.id);notify('Admitted · '+o.email)
 })
 async function page(offset){
  const {rows,more}=await call('bookings',{id:s.id,offset})
  if(revision!==current)return
  $('records').innerHTML=rows.length?'<div class="scroll"><table><thead><tr><th>Buyer</th><th>Booked</th><th>Status</th><th>Ticket email</th><th>Check-in</th></tr></thead><tbody>'+
  rows.map(o=>'<tr><td>'+esc(o.email)+'</td><td>'+esc(o.created?stamp(s,o.created):'—')+'</td><td>'+(o.state==='paid'?'<b>Paid</b>':o.state==='held'?'On hold':'Expired')+'</td><td>'+(o.state!=='paid'?'—':o.buyer_sent?'Sent':'Pending')+'</td><td>'+esc(o.used_at?stamp(s,o.used_at):'—')+'</td></tr>').join('')+
  '</tbody></table></div><div id="pages"></div>':'<p>No bookings for this show yet.</p>'
  for(const [label,next] of [['Previous',offset-50],['Next',offset+50]]){
   if(next<0||next>offset&&!more)continue
   const btn=document.createElement('button');btn.textContent=label;btn.onclick=()=>run(btn,()=>page(next));$('pages').append(btn)
  }
 }
 await page(0)
}
$('close').onclick=()=>$('editor').close()
$('archiveToggle').onclick=()=>run($('archiveToggle'),async()=>{
 archived=!archived
 try{await dashboard('')}catch(e){archived=!archived;throw e}
})
$('refresh').onclick=()=>run($('refresh'),()=>dashboard())
$('event').onchange=()=>run($('event'),details)
$('logout').onclick=()=>run($('logout'),async()=>{await call('logout');signedIn(false)})
submit('login',async f=>{await call('login',f);$('login').reset();await dashboard()})
let editing=null,photos=[]
function thumbnails(){
 $('thumbs').replaceChildren()
 photos.forEach((photo,i)=>{
  const item=document.createElement('div')
  const img=new Image()
  img.alt=i?'Photo '+(i+1):'Cover'
  img.src=photo.url
  item.append(img)
  for(const action of ['Cover','Remove']){
   const btn=document.createElement('button')
   btn.type='button';btn.textContent=action;btn.disabled=!i&&action==='Cover'
   btn.onclick=()=>{
    photos.splice(i,1)
    if(action==='Cover')photos.unshift(photo)
    else if(photo.file)URL.revokeObjectURL(photo.url)
    thumbnails()
   }
   item.append(btn)
  }
  $('thumbs').append(item)
 })
}
function addLink(){
 const url=$('imageURL').value.trim()
 if(!url)return true
 if(photos.length>=5||!URL.canParse(url)||!url.startsWith('https://')){
  $('error').textContent='Use HTTPS links and up to five photos.';return false
 }
 photos.push({url});$('imageURL').value='';thumbnails();return true
}
$('addURL').onclick=addLink
$('photos').onchange=e=>{
 const files=Array.from(e.target.files);e.target.value=''
 if(photos.length+files.length>5||files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>15*1024*1024)){
  $('error').textContent='Choose up to five JPEG, PNG or WebP images under 15 MB each.';return
 }
 files.forEach(file=>photos.push({file,url:URL.createObjectURL(file)}))
 thumbnails()
}
async function sendPhoto(photo){
 if(!photo.file)return photo.url
 if(photo.saved)return photo.saved
 const bitmap=await createImageBitmap(photo.file)
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height))
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale))
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close()
 const body=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.83))
 if(!body||body.size>2097152)throw Error('Image too large. Try a smaller photo.')
 const response=await fetch('/api/admin/image',{method:'POST',body})
 const result=await response.json()
 if(!response.ok)throw Error(result.error)
 photo.saved=result.url
 return result.url
}
function setClock(el,time,label){
 const [hour,minute]=(time||'').split(':').map(Number)
 el.replaceChildren()
 function choice(name,values,selected){
  const field=document.createElement('select')
  field.required=true
  field.setAttribute('aria-label',label+' '+name)
  field.add(new Option(name,''))
  for(const v of values)field.add(new Option(v,v))
  field.value=time?String(selected):''
  el.append(field)
 }
 choice('Hr',Array.from({length:12},(_,i)=>i+1),hour%12||12)
 choice('Min',Array.from({length:60},(_,i)=>String(i).padStart(2,'0')),String(minute).padStart(2,'0'))
 choice('AM/PM',['AM','PM'],hour>=12?'PM':'AM')
}
function readClock(el){
 const [h,m,period]=Array.from(el.children,x=>x.value)
 return String(Number(h)%12+(period==='PM'?12:0)).padStart(2,'0')+':'+m
}
function activity(item={}){
 if($('agenda').children.length>=18)return
 const row=document.createElement('div')
 row.className='activity'
 row.innerHTML='<div class="clock"></div><input aria-label="Activity name" placeholder="Doors open, headline act…" maxlength="120" required><button type="button" aria-label="Remove activity">×</button>'
 setClock(row.children[0],item.time,'Activity')
 row.children[1].value=item.label||''
 row.lastChild.onclick=()=>row.remove()
 $('agenda').append(row)
}
$('addTime').onclick=()=>activity()
function localStart(s){
 const d=new Date(s.starts)
 return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
const initialHint=$('releaseHint').textContent
function editor(s){
 editing=s||null
 $('create').reset()
 $('error').textContent=''
 const fields=$('create').elements
 setClock($('startClock'),s?localStart(s).slice(11):'','Show start')
 fields.released.readOnly=!!s
 fields.price.readOnly=!!s?.released
 fields.capacity.min=Math.max(1,s?.released||0)
 $('releaseHint').textContent=s?'Use Release tickets in the dashboard to increase inventory.'+(s.released?' Price is locked after release.':'')+' Changes do not email ticket holders.':initialHint
 if(s){
  for(const key of ['title','venue','capacity','released'])fields.namedItem(key).value=s[key]
  fields.showDate.value=localStart(s).slice(0,10)
  fields.price.value=(s.cents/100).toFixed(2)
 }
 $('editor').querySelector('h3').textContent=s?'Edit show':'Publish a show'
 $('saveEvent').textContent=s?'Save changes':'Publish show ↗'
 $('agendaNote').textContent=(s?s.title+' · '+stamp(s,s.starts)+' · '+s.zone:zone)+' · Activities use the show date and are sorted by time.'
 $('create').elements.description.value=s?.info?.description||''
 photos=(s?.info?.images|| (s?.poster?[s.poster]:[])).map(url=>({url}))
 thumbnails()
 $('agenda').replaceChildren()
 s?.info?.schedule?.forEach(activity)
 $('editor').showModal();$('editor').scrollTop=0
}
$('editor').onclose=()=>{for(const p of photos)if(p.file)URL.revokeObjectURL(p.url)}
$('new').onclick=()=>editor()
submit('create',async f=>{
 if(!addLink())return
 const schedule=Array.from($('agenda').children,row=>({time:readClock(row.children[0]),label:row.children[1].value.trim()}))
 const payload={description:f.description,schedule,images:[]}
 const target=editing
 if(target)Object.assign(payload,{id:target.id,revision:target.info?.revision??null})
 f.starts=f.showDate+'T'+readClock($('startClock'))
 const sameTime=target&&f.starts===localStart(target)
 Object.assign(payload,{title:f.title.trim(),venue:f.venue.trim(),zone:sameTime?target.zone:zone,starts:sameTime?target.starts:new Date(f.starts).toISOString(),capacity:Number(f.capacity),released:Number(f.released),cents:Math.round(Number(f.price)*100)})
 const pending=[...photos]
 for(const p of pending)payload.images.push(await sendPhoto(p))
 if(!$('editor').open||target!==editing)return
 const {id}=await call(target?'update-show':'show',payload)
 $('editor').close()
 archived=false;await inbox('shows');await dashboard(id);notify((target?'Updated · ':'Published · ')+payload.title)
})

dashboard().catch(e=>{signedIn(false);if(e.message!=='Sign in to manage shows.')notify(e.message)})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})

let inboxVersion=0
const captions={name:'Full name',email:'Email',phone:'Phone',city:'City',date:'Preferred date',time:'Venue local time',occasion:'Occasion',guests:'Guests',venue:'Venue',budget:'Budget (USD)',performance:'Performance',experience:'Experience',profile:'Social link',notes:'Notes'}
async function inbox(kind,offset=0){
 stopScanner()
 const version=++inboxVersion
 const area=$('inbox')
 $('showDesk').hidden=kind!=='shows'
 area.hidden=kind==='shows'
 area.replaceChildren()
 for(const btn of $('sections').children)btn.setAttribute('aria-pressed',String(btn.dataset.kind===kind))
 if(kind==='shows')return
 const heading=document.createElement('div')
 heading.className='heading'
 heading.innerHTML='<h3>'+(kind==='mic'?'Open mic registrations':'Private event requests')+'</h3><button class="btn black">Refresh</button>'
 const refresh=heading.querySelector('button')
 refresh.onclick=()=>run(refresh,()=>inbox(kind))
 area.append(heading)
 const {rows,more}=await call('requests',{kind,offset})
 if(version!==inboxVersion)return
 if(!rows.length)area.insertAdjacentHTML('beforeend','<p>No requests yet.</p>')
 for(const row of rows){
  const d=row.details,card=document.createElement('details')
  card.className='box request'
  card.innerHTML='<summary><strong>'+esc(d.name)+'</strong><span>'+esc(d.performance||d.occasion)+' · '+esc(d.city)+' · '+esc(d.date||'Next available')+'</span><b>'+esc(row.status)+'</b></summary>'+
  '<p>Received '+esc(new Date(row.created).toLocaleString())+'<br>Reference '+esc(row.id)+'</p><dl>'+
  Object.entries(captions).filter(([k])=>d[k]).map(([k,title])=>'<dt>'+title+'</dt><dd>'+esc(k==='time'&&/^\d\d:\d\d$/.test(d[k])?new Date('2000-01-01T'+d[k]+'Z').toLocaleTimeString('en-US',{timeZone:'UTC',hour12:true,hour:'numeric',minute:'2-digit'}):d[k])+'</dd>').join('')+
  '</dl><form><label>Request status<select>'+['New','Contacted','Confirmed','Declined'].map(v=>'<option '+(row.status===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button class="btn hot">Update status</button></form><p role="status"></p>'
  card.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   const status=card.querySelector('select').value
   run(card.querySelector('button'),async()=>{
    await call('request-status',{id:row.id,status})
    card.querySelector('b').textContent=status
    card.lastChild.textContent='Saved. Contact the guest directly to let them know.'
   })
  }
  area.append(card)
 }
 for(const [label,next] of [['Previous',offset-20],['Next',offset+20]]){
  if(next<0||next>offset&&!more)continue
  const button=document.createElement('button')
  button.textContent=label;button.className='btn black'
  button.onclick=()=>run(button,()=>inbox(kind,next))
  area.append(button)
 }
}
for(const button of $('sections').children)button.onclick=()=>run(button,()=>inbox(button.dataset.kind))
