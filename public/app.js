const $=id=>document.getElementById(id)
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let shows=[],available=false,checkout=false
async function api(path,body){
 if(path==='book'&&!checkout)throw Error('Checkout is paused.')
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
 const out=await r.json().catch(()=>({error:'Could not reach the box office. Please retry or call +1 408-375-5746.'}))
 if(path==='shows'){
  available=r.ok&&out.requests===true
  if(checkout!==out.live){shows=[];$('showsList').replaceChildren()}
  checkout=r.ok&&out.live===true
  $('salesStatus').hidden=available&&(checkout||!out.shows?.some(s=>s.released>0&&!closed(s)))
  $('salesStatus').textContent=available?'Ticket checkout is paused. Open mic and private event requests are open.':checkout?'Event requests are temporarily unavailable.':'Ticket sales and event requests are temporarily unavailable.'
  if(!r.ok||!out.calendar){
   shows=[];$('spotlight').replaceChildren();$('showsList').textContent='Ticket sales are temporarily unavailable. Please check back soon.'
   throw Error('Sales unavailable')
  }
 }
 if(!r.ok)throw Error(out.error||'Unable to submit. Please try again.')
 return out
}
function panel(html){
 $('panel').innerHTML=html
 $('msg').textContent=''
 if(!$('modal').open)$('modal').showModal()
 $('modal').scrollTop=0
}
$('close').onclick=()=>$('modal').close()
$('modal').onclose=()=>{$('panel').replaceChildren();if(location.pathname==='/admin'||location.search)history.replaceState(null,'','/')}
$('menu').onclick=()=>$('menu').setAttribute('aria-expanded',$('nav').classList.toggle('open'))
$('nav').onclick=()=>{$('nav').classList.remove('open');$('menu').setAttribute('aria-expanded',false)}
$('ticker').innerHTML='<span>'+['Stand-up Comedy','Open Mic','Private Events','Bollywood Bingo','Comedy & DJ Nights','Live Shows'].map(x=>'<b>✳</b>'+x).join('')+'</span>'
$('ticker').innerHTML=$('ticker').innerHTML.repeat(4)
$('ticker').setAttribute('aria-hidden','true')
const scenes=[
 [27,'In the spotlight'],[9,'At the mic'],[33,'Bollywood Bingo'],[16,'A full house'],
 [31,'On stage'],[5,'After the show'],[17,'Live stand-up'],[32,'A night out'],
 [43,'Stand-up set'],[7,'The welcome crew'],[35,'In the audience'],[19,'Up close'],
 [2,'Backstage'],[34,'Solo set'],[8,'Celebrations'],[4,'Between shows'],
 [14,'At the premiere'],[18,'Under the lights'],[25,'Together after the show'],[13,'Before doors open']
]
function photo([n,label]){
 const box=document.createElement('div'),img=new Image()
 box.className='photo';img.alt=label;img.loading='lazy';img.draggable=false
 img.src='/live-'+n+'.jpg';box.append(img);return box
}
function swipe(el,move,native=false){
 let start=null,dragged=false
 el.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return
  dragged=false
  if(native&&e.pointerType!=='mouse')return
  start={x:e.clientX,y:e.clientY,id:e.pointerId,scroll:el.scrollLeft}
 })
 el.addEventListener('pointermove',e=>{
  if(start?.id!==e.pointerId)return
  const dx=e.clientX-start.x
  if(!dragged&&Math.abs(dx)>9&&Math.abs(dx)>Math.abs(e.clientY-start.y)){
   dragged=true;el.setPointerCapture(e.pointerId);el.classList.add('dragging')
  }
  if(dragged&&native)el.scrollLeft=start.scroll-dx
 })
 el.addEventListener('pointerup',e=>{
  if(start?.id!==e.pointerId)return
  const dx=e.clientX-start.x,old=start.scroll
  start=null;el.classList.remove('dragging')
  if(dragged&&Math.abs(dx)>32){
   if(native){
    const step=el.firstElementChild.offsetWidth+22
    el.scrollTo({left:old-Math.sign(dx)*step*Math.max(1,Math.round(Math.abs(dx)/step)),behavior:'smooth'})
   }else move(dx<0?1:-1)
  }
 })
 el.addEventListener('pointercancel',()=>{start=null;el.classList.remove('dragging')})
 el.addEventListener('click',e=>{if(dragged&&e.detail){e.preventDefault();e.stopPropagation();dragged=false}},true)
 el.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}})
}
function fullPhoto(index){
 const [n,label]=scenes[index]
 panel('<img class="fullPhoto" src="/live-'+n+'.jpg" alt="'+label+'"><div class="pager"><button aria-label="Previous image">←</button><b>'+label+'</b><button aria-label="Next image">→</button></div>')
 const change=dir=>fullPhoto((index+dir+scenes.length)%scenes.length)
 const controls=$('panel').querySelectorAll('button')
 controls[0].onclick=()=>change(-1);controls[1].onclick=()=>change(1)
 swipe($('panel').firstChild,change)
}
scenes.forEach((scene,i)=>{
 const btn=document.createElement('button')
 btn.className='artist';btn.append(photo(scene),scene[1]+' ↗')
 btn.onclick=()=>fullPhoto(i)
 $('artists').append(btn)
})
for(const i of [5,4,7,9]){
 const btn=document.createElement('button')
 btn.append(photo(scenes[i]));btn.onclick=()=>fullPhoto(i);$('gallery').append(btn)
}
swipe($('artists'),d=>$(d===1?'next':'prev').click(),true)
fetch('/assets.json').then(r=>r.json()).then(list=>{
 for(const a of list.slice(0,20)){
  const btn=document.createElement('button');btn.textContent=a.name+' ↗'
  btn.onclick=()=>panel('<h3>'+esc(a.name)+'</h3><p>'+esc(a.bio||a.summary)+'</p>')
  $('names').append(btn)
 }
}).catch(()=>{$('roster').hidden=true})
for(const [id,dir] of [['next',1],['prev',-1]])$(id).onclick=()=>{
 const a=$('artists')
 if(dir===1&&a.scrollLeft+a.clientWidth>=a.scrollWidth-3)a.scrollLeft=0
 else if(dir===-1&&a.scrollLeft<2)a.scrollLeft=a.scrollWidth
 else a.scrollBy({left:dir*(a.firstChild.offsetWidth+22),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
}
const date=(s,options)=>new Date(s.starts).toLocaleString('en-US',{timeZone:s.zone,...options})
const when=s=>date(s,{weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})
const price=s=>'$'+(s.cents/100).toFixed(2)
const closed=s=>Date.parse(s.starts)<=Date.now()+2100000
function ticket(s,featured){
 const row=document.createElement('article')
 row.className='ticket'
 const label=closed(s)?'Sales closed':!s.released?'Coming soon':!s.remaining?(s.released<s.capacity?'More to come':s.sold<s.released?'All held':'Sold out'):''
 const flag=!checkout&&!label?'General admission':featured?'★ Featured show':label|| (s.remaining<=10?s.remaining+' left in this release':'On sale now')
 const time='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>'
 const pin='<svg viewBox="0 0 24 24"><path d="M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13Z"/><circle cx="12" cy="9" r="3"/></svg>'
 row.innerHTML='<div class="stage"><time>'+date(s,{month:'short'})+'<b>'+date(s,{day:'2-digit'})+'</b></time><span class="flag">'+flag+'</span><h3>'+esc(s.title)+'</h3></div>'+
 '<div class="lines"><div>'+time+esc(when(s))+'</div><div>'+pin+esc(s.venue)+'</div></div>'+
 '<div class="stub"><div><strong>'+price(s)+'</strong><small>General admission</small></div><button class="btn hot" '+(label?'disabled':'')+'>'+(label||(checkout?'Buy ticket ↗':'Ticket options ↗'))+'</button></div>'
 const img=new Image()
 img.alt='';img.loading=featured?'eager':'lazy';img.draggable=false
 img.onerror=()=>{img.onerror=null;img.src='/live-33.jpg'}
 img.src=s.poster||s.info?.images?.[0]||'/live-33.jpg'
 row.firstChild.prepend(img)
 row.querySelector('button').onclick=()=>book(s)
 if(!closed(s)&&!s.remaining&&s.sold<s.released){
  const resume=row.querySelector('button')
  resume.disabled=false;resume.textContent='Resume checkout'
 }
 const more=document.createElement('button')
 more.className='moreEvent'
 more.textContent=s.info?.schedule?.length?'Event details & schedule →':'Event details →'
 more.onclick=()=>eventPage(s,label)
 const lines=row.querySelector('.lines')
 if(s.info?.description){
  const snippet=document.createElement('p')
  snippet.className='snippet';snippet.textContent=s.info.description
  lines.append(snippet)
 }
 lines.append(more)
 return row
}
let featureIndex=0
function renderFeature(list){
 const wrap=$('spotlight')
 wrap.replaceChildren()
 if(!list.length)return
 const frames=list.flatMap(s=>[...new Set([s.poster,...(s.info?.images||[]),'/live-33.jpg','/live-13.jpg'].filter(Boolean))].map(url=>[s,url]))
 const draw=dir=>{
  featureIndex=(featureIndex+dir+frames.length)%frames.length
  const [s,url]=frames[featureIndex]
  const card=ticket(s,true)
  card.querySelector('img').src=url
  const controls=document.createElement('div')
  controls.className='pager slideControls'
  controls.innerHTML='<button aria-label="Previous slide">←</button><span aria-live="polite">'+(featureIndex+1)+' / '+frames.length+'</span><button aria-label="Next slide">→</button>'
  controls.firstChild.onclick=()=>draw(-1);controls.lastChild.onclick=()=>draw(1)
  card.querySelector('.stage').append(controls)
  swipe(card,draw)
  wrap.replaceChildren(card)
 }
 draw(0)
}
function render(){
 const list=$('showsList')
 list.replaceChildren()
 const filtered=shows.filter(s=>!$('filter').value||s.venue===$('filter').value)
 renderFeature(filtered)
 if(!filtered.length)list.innerHTML='<div class="empty">No upcoming shows yet. <a href="#mic">Interested in performing?</a></div>'
 for(const s of filtered)list.append(ticket(s,false))
}
$('filter').onchange=()=>{featureIndex=0;render()}
async function refresh(){
 const out=await api('shows')
 const before=$('filter').value
 if($('showsList').children.length&&JSON.stringify(shows)===JSON.stringify(out.shows)&&shows.every(s=>Math.abs(Date.parse(s.starts)-Date.now()-2100000)>60000))return; shows=out.shows
 $('filter').replaceChildren(new Option('All locations',''))
 for(const v of new Set(shows.map(s=>s.venue)))$('filter').add(new Option(v,v,false,v===before))
 render()
}
function bind(id,handler){
 const form=$(id)
 form.onsubmit=async e=>{
 e.preventDefault()
 const button=form.querySelector('button')
 button.disabled=true;$('msg').textContent='Working…'
 try{await handler(Object.fromEntries(new FormData(form)))}
 catch(err){$('msg').textContent=err.message;refresh().catch(()=>{})}
 finally{button.disabled=false}
 }
}
function showInfo(s){
 const {images=[],description='',schedule=[]}=s.info||{}
 const gallery=images.length?images:(s.poster?[s.poster]:[])
 const clock=t=>new Date('2000-01-01T'+t+':00Z').toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'UTC'})
 return (gallery.length?'<div class="eventGallery">'+gallery.map((url,i)=>'<img alt="'+esc(s.title)+' photo '+(i+1)+'" src="'+esc(url)+'" loading="lazy">').join('')+'</div>':'')+
 (description?'<p class="description">'+esc(description)+'</p>':'')+
 (schedule.length?'<h4>Show schedule</h4><ol class="timeline">'+schedule.map(({time,label})=>'<li><time>'+clock(time)+'</time><span>'+esc(label)+'</span></li>').join('')+'</ol>':'')
}
function eventPage(s,disabled){
 panel('<h3>'+esc(s.title)+'</h3><p>'+esc(when(s))+'<br>'+esc(s.venue)+'</p>'+showInfo(s)+'<button id="eventBook" class="btn hot" '+(disabled?'disabled':'')+'>'+(disabled||(checkout?'Buy ticket · ':'Ticket options · ')+price(s))+'</button>')
 $('eventBook').onclick=()=>book(s)
}
function book(s){
 location.assign('/checkout.html?show='+encodeURIComponent(s.id))
}
async function start(){
 await refresh()
 
 const params=new URLSearchParams(location.search)
 if(params.has('cancelled'))panel('<h3>Checkout cancelled</h3><p>Use the same email to resume checkout. Unpaid holds expire after about 34 minutes.</p>')
 if(params.has('order')){
 panel('<h3>Confirming payment</h3><p>Your ticket will be emailed once payment is confirmed.</p>')
 for(let i=0;i<12&&$('modal').open;i++){
 const o=await api('status',{id:params.get('order')})
 if(!$('modal').open)return
 if(o.paid){panel('<h3>Payment received</h3><p>'+(o.sent?'Your PDF ticket has been sent.':'Your ticket is being emailed.')+' Show the QR at the door.</p>');return}
 await new Promise(resolve=>setTimeout(resolve,5000))
 }
 }
}
start().catch(()=>{if($('salesStatus').hidden)$('showsList').textContent='Could not load shows. Refresh to try again.'})
setInterval(()=>{if(!document.hidden&&!$('modal').open)refresh().catch(()=>{})},30000)

function requestForm(kind){

 const mic=kind==='mic'
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date())
 const title=mic?'Open mic':'Private event'
 const extra=mic?
 '<label>Performance type<select name="performance"><option>Stand-up</option><option>Poetry</option><option>Storytelling</option><option>Other</option></select></label>'+
 '<label>Experience<select name="experience"><option>First time</option><option>Beginner</option><option>Intermediate</option><option>Professional</option></select></label>'+
 '<label class="wide">Instagram or YouTube link (optional)<input type="url" name="profile" maxlength="500" placeholder="https://"></label>':
 '<label>Start time at venue<input type="time" name="time" required></label>'+
 '<label>Expected guests<input type="number" min="1" max="999999" name="guests" required></label>'+
 '<label class="wide">Occasion<input name="occasion" maxlength="100" placeholder="Birthday, company dinner…" required></label>'+
 '<label class="wide">Venue or address (optional)<input name="venue" maxlength="220"></label>'+
 '<label class="wide">Budget in USD (optional)<input name="budget" maxlength="80" placeholder="Amount or range"></label>'
 panel('<div class="eyebrow">Desi Comedy Live</div><h3>'+title+'</h3><p>'+(mic?'Tell us about your act. Leave the date blank for the next available slot.':'Tell us about your event. Our team will follow up about availability and pricing.')+'</p>'+
 '<form id="inquiry" method="post"><label class="wide">Full name<input name="name" autocomplete="name" maxlength="100" required></label>'+
 '<label class="wide">Email<input type="email" name="email" autocomplete="email" maxlength="254" required></label>'+
 '<label>Phone<input type="tel" name="phone" autocomplete="tel" maxlength="35" required></label>'+
 '<label>'+(mic?'City':'Event city')+'<input name="city" maxlength="160" required></label>'+
 '<label class="'+(mic?'wide':'')+'">Preferred date'+(mic?' (optional)':'')+'<input name="date" type="date" min="'+today+'" '+(mic?'':'required')+'></label>'+extra+
 '<label class="wide">'+(mic?'About your act':'Event details')+' (optional)<textarea rows="3" name="notes" maxlength="1200"></textarea></label>'+
 '<small class="wide">'+('')+'Submitting a request does not guarantee a booking.</small>'+
 '<button class="btn hot wide">'+(mic?'Request a slot':'Request a booking')+' ↗</button></form>')
 bind('inquiry',async fields=>{
  const out=await api('requests',{...fields,kind})
  if(!out.reference)throw Error('No confirmation received. Please call the box office.')
  if(!$('inquiry')||!$('modal').open)return
  panel('<h3>'+('Request received')+'</h3><p>'+title+' · '+esc(fields.name)+'</p><p>'+('Our team will contact you to confirm availability.')+'</p><small>Reference</small><p><code>'+esc(out.reference)+'</code></p><button class="btn black" id="done">Done</button>')
  $('done').onclick=()=>$('modal').close()
 })
}
$('micRequest').onclick=()=>requestForm('mic')
$('privateRequest').onclick=()=>requestForm('private')
$('partyLink').onclick=e=>{e.preventDefault();requestForm('private')}
