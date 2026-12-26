const $=id=>document.getElementById(id)
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let shows=[],available=false,checkout=false,assets=[]
async function api(path,body){
 if(path==='book'&&!checkout)throw Error('Checkout is paused.')
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
 const out=await r.json()
 if(path==='shows'){
  available=r.ok&&out.requests===true
  if(checkout!==out.live)shows=[]
  checkout=r.ok&&out.live===true
  $('salesStatus').hidden=available&&(checkout||!out.shows?.some(s=>s.released>0&&!closed(s)))
  $('salesStatus').textContent=available?'Ticket checkout is paused. Open mic and private event requests are open.':checkout?'Event requests are temporarily unavailable.':'Ticket sales and event requests are temporarily unavailable.'
  if(!r.ok||!out.calendar){
   shows=[];$('spotlight').replaceChildren();$('showsList').textContent='Ticket sales are temporarily unavailable. Please check back soon.'
   throw Error('Sales unavailable')
  }
 }
 if(!r.ok)throw Error(out.error)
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
function photo(a){
 const box=document.createElement('div'),image=new Image()
 box.className='photo'
 image.alt=a.name;image.loading='lazy'
 image.onerror=()=>{image.remove()}
 image.src=a.local||a.url
 box.append(image)
 return box
}
async function lineup(){
 assets=await (await fetch('/assets.json')).json()
 assets.slice(0,20).forEach(a=>{
 const btn=document.createElement('button')
 btn.className='artist';btn.append(photo(a),a.name+' ↗')
 btn.onclick=()=>{
 panel('<h3>'+esc(a.name)+'</h3><p>'+esc(a.bio||a.summary)+'</p><a class="btn black" href="#shows">Explore Shows ↗</a>')
 $('panel').prepend(photo(a));$('panel').querySelector('a').onclick=()=>$('modal').close()
 }
 $('artists').append(btn)
 })
 for(const a of assets.slice(-4))$('gallery').append(photo(a))
}
lineup()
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
 const label=closed(s)?'Sales closed':!s.released?'Coming soon':!checkout?'Checkout paused':!s.remaining?(s.released<s.capacity?'More to come':s.sold<s.released?'All held':'Sold out'):''
 const flag=featured?'★ Featured show':label|| (s.remaining<=10?s.remaining+' left in this release':'On sale now')
 const time='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>'
 const pin='<svg viewBox="0 0 24 24"><path d="M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13Z"/><circle cx="12" cy="9" r="3"/></svg>'
 row.innerHTML='<div class="stage"><time>'+date(s,{month:'short'})+'<b>'+date(s,{day:'2-digit'})+'</b></time><span class="flag">'+flag+'</span><h3>'+esc(s.title)+'</h3></div>'+
 '<div class="lines"><div>'+time+esc(when(s))+'</div><div>'+pin+esc(s.venue)+'</div></div>'+
 '<div class="stub"><div><strong>'+price(s)+'</strong><small>General admission</small></div><button class="btn hot" '+(label?'disabled':'')+'>'+(label||'Book now ↗')+'</button></div>'
 if(s.poster){
  const img=new Image()
  img.alt='';img.loading=featured?'eager':'lazy';img.onerror=()=>img.remove();img.src=s.poster
  row.firstChild.prepend(img)
 }
 row.querySelector('button').onclick=()=>book(s)
 if(checkout&&!closed(s)&&!s.remaining&&s.sold<s.released){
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
function render(){
 const list=$('showsList')
 list.replaceChildren()
 const filtered=shows.filter(s=>!$('filter').value||s.venue===$('filter').value)
 const main=filtered.find(s=>!closed(s)&&s.remaining>0)||filtered[0]
 $('spotlight').replaceChildren(...(main?[ticket(main,true)]:[]))
 if(!filtered.length)list.innerHTML='<div class="empty">No upcoming shows yet. <a href="#mic">Interested in performing?</a></div>'
 for(const s of filtered)list.append(ticket(s,false))
}
$('filter').onchange=render
async function refresh(){
 const out=await api('shows')
 const before=$('filter').value
 if(shows.length&&JSON.stringify(shows)===JSON.stringify(out.shows)&&shows.every(s=>Math.abs(Date.parse(s.starts)-Date.now()-2100000)>60000))return; shows=out.shows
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
 panel('<h3>'+esc(s.title)+'</h3><p>'+esc(when(s))+'<br>'+esc(s.venue)+'</p>'+showInfo(s)+'<button id="eventBook" class="btn hot" '+(disabled?'disabled':'')+'>'+(disabled||'Book now · '+price(s))+'</button>')
 $('eventBook').onclick=()=>book(s)
}
function book(s,email=''){
 panel('<h3>'+esc(s.title)+'</h3><p>'+esc(when(s))+'<br>'+esc(s.venue)+'</p>'+(email?'':showInfo(s))+'<strong>1 × General admission · '+price(s)+'</strong><p>One ticket per email for this show. '+('We’ll email a code to confirm your address before Stripe checkout.')+'</p><form id="buy">'+(email?'<label>Enter the code sent to '+esc(email)+'<input name="pin" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}"></label>':'<label>Email address<input name="email" type="email" required autocomplete="email"></label>')+'<button class="btn hot">'+(email?'Pay with Stripe':'Send code')+'</button></form>')
 bind('buy',async fields=>{
 const out=await api('book',{id:s.id,email,...fields})
 if(out.verify)return book(s,fields.email)
 if(out.url){if(new URL(out.url).origin!=='https://checkout.stripe.com')throw Error('Invalid checkout address');location.assign(out.url);return}
 throw Error('Checkout is unavailable. Please try again later.')

 })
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
 if(!available)return panel('<h3>Requests temporarily unavailable</h3><p>Please check back soon or call <a href="tel:+14083755746">+1 408-375-5746</a>.</p>')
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
  if(!$('inquiry')||!$('modal').open)return
  panel('<h3>'+('Request received')+'</h3><p>'+title+' · '+esc(fields.name)+'</p><p>'+('Our team will contact you to confirm availability.')+'</p><small>Reference</small><p><code>'+esc(out.reference)+'</code></p><button class="btn black" id="done">Done</button>')
  $('done').onclick=()=>$('modal').close()
 })
}
$('micRequest').onclick=()=>requestForm('mic')
$('privateRequest').onclick=()=>requestForm('private')
$('partyLink').onclick=e=>{e.preventDefault();requestForm('private')}
