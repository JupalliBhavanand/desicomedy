const root=document.querySelector('[data-feed]')
const type=root.dataset.feed
function element(tag,text){
 const el=document.createElement(tag)
 if(text)el.textContent=text
 return el
}
function image(url,alt){
 const img=new Image()
 img.src=url;img.alt=alt;img.loading='lazy'
 return img
}
function view(item){
 const dialog=element('dialog'),close=element('button','×')
 dialog.className='postView'
 close.className='dismissView';close.setAttribute('aria-label','Close')
 close.onclick=()=>dialog.close()
 const title=element('h3',item.title)
 dialog.append(close,title)
 if(type==='album'){
  const img=image(item.images[0],item.title)
  const bar=element('div'),prev=element('button','←'),next=element('button','→'),count=element('span')
  prev.setAttribute('aria-label','Previous photo');next.setAttribute('aria-label','Next photo')
  count.setAttribute('aria-live','polite')
  bar.className='postPager';bar.append(prev,count,next)
  let index=0
  function move(step){
   index=(index+step+item.images.length)%item.images.length
   img.src=item.images[index];count.textContent=(index+1)+' / '+item.images.length
   img.alt=item.title+' photo '+(index+1)
  }
  prev.onclick=()=>move(-1);next.onclick=()=>move(1)
  dialog.onkeydown=e=>{if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)}
  let start
  img.ontouchstart=e=>start=e.touches[0].clientX
  img.ontouchend=e=>{const delta=e.changedTouches[0].clientX-start;if(Math.abs(delta)>45)move(delta<0?1:-1)}
  move(0);dialog.append(img)
  if(item.images.length>1)dialog.append(bar)
 }else if(item.images.length)dialog.append(image(item.images[0],item.title))
 if(item.body)dialog.append(element('p',item.body))
 dialog.onclose=()=>dialog.remove()
 document.body.append(dialog);dialog.showModal()
}
function render(item){
 const card=element(type==='winner'?'article':'button')
 card.className='postCard'
 if(item.images[0])card.append(image(item.images[0],item.title))
 const meta=type==='album'?item.images.length+(item.images.length===1?' photo':' photos'):type==='winner'?'★ Winner':new Date(item.date).toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'})
 card.append(element('small',meta),element('strong',item.title))
 if(type==='winner'){
  if(item.body)card.append(element('span',item.body))
 }else{
  card.append(element('span',type==='issue'?'Read issue →':'Open album →'))
  card.onclick=()=>view(item)
 }
 root.querySelector('.postGrid').append(card)
}
async function load(){
 const state=root.querySelector('[role=status]')
 try{
  const response=await fetch('/api/feed/'+type,{cache:'no-store'})
  if(!response.ok)throw Error()
  const {items}=await response.json()
  state.textContent=items.length?'':type==='issue'?'The first issue will appear here.':'No winners announced yet. Check back here after the draw.'
  if(items.length)root.hidden=false
  items.forEach(render)
 }catch{state.textContent='Unable to load this section. Refresh to try again.'}
}
load()
