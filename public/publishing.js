const $=id=>document.getElementById(id)
const config={
 issue:['Newsletters','New newsletter','Headline','Newsletter text','Cover photo','/newsletter.html#issues'],
 album:['Past shows','New album','Show name','Caption (optional)','Show photos','/#albums'],
 winner:['Giveaway winners','New winner','Public display name','Prize or announcement (optional)','Winner photo','/giveaway.html#winners']
}
function button(label,fn){
 const el=document.createElement('button')
 el.type='button';el.className='btn black';el.textContent=label;el.onclick=fn
 return el
}
export function publisher({call,sendPhoto,inbox,run,notify,deleteButton}){
 const dialog=$('composer'),form=$('postForm'),files=$('postFiles'),status=$('postStatus')
 let type,row,entryId,page,photos=[],busy=false
 function clear(){
  for(const p of photos)if(p.file)URL.revokeObjectURL(p.url)
  photos=[];$('postThumbs').replaceChildren()
  form.reset();row=null;entryId=null
 }
 function draw(){
  $('postThumbs').replaceChildren()
  photos.forEach((p,i)=>{
   const tile=document.createElement('div'),img=new Image()
   img.src=p.url;img.alt='Photo '+(i+1)
   tile.append(img)
   if(type==='album'){
    const cover=button(i?'Make cover':'Cover',()=>{photos.splice(i,1);photos.unshift(p);draw()})
    cover.disabled=i===0;tile.append(cover)
   }
   tile.append(button('Remove',()=>{
    photos.splice(i,1);if(p.file)URL.revokeObjectURL(p.url);draw()
   }))
   $('postThumbs').append(tile)
  })
  $('rights').hidden=type!=='winner'||!photos.length
  $('fileHelp').textContent=(type==='album'?photos.length+' of 100 photos. The first is the cover. ':'')+'JPEG, PNG or WebP, up to 15 MB each.'
 }
 files.onchange=()=>{
  const selection=Array.from(files.files);files.value=''
  if(!selection.length)return
  if((type==='album'&&photos.length+selection.length>100)||selection.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>15728640)){
   status.textContent='Check the file types, sizes and photo count.';return
  }
  if(type!=='album'){
   if(photos[0]?.file)URL.revokeObjectURL(photos[0].url)
   photos=[];$('permission').checked=false
  }
  photos.push(...selection.map(file=>({file,url:URL.createObjectURL(file)})))
  status.textContent='';draw()
 }
 function open(kind,item=null,entry=null,offset=0){
  clear();type=kind;row=item;entryId=entry?.id;page=offset
  const d=item?.details||{},e=entry?.details
  const [,create,title,body,photo]=config[kind]
  $('composerHeading').textContent=item?'Edit '+({issue:'newsletter',winner:'winner',album:'album'}[kind]):create
  $('labelTitle').textContent=title;$('postTitle').value=e?.display||d.title||'';$('postTitle').readOnly=!!entry
  $('labelBody').textContent=body;$('postBody').maxLength=type==='issue'?20000:500
  $('postBody').rows=type==='issue'?10:3;$('postBody').value=e?.award||d.body||''
  $('labelImages').textContent=photo;files.multiple=kind==='album'
  photos=(e?.photo?[e.photo]:d.images||[]).map(url=>({url}))
  const live=(entry||item)?.status==='Confirmed'
  $('putLive').textContent=live?'Update publication':'Publish'
  $('draft').hidden=!!entry&&!live
  $('draft').textContent=live?'Unpublish':kind==='album'?'Save folder':'Save draft'
  status.textContent=type==='issue'?'Publishes to the newsletter page only.':''
  draw();dialog.showModal();dialog.scrollTop=0
 }
 $('dismissPost').onclick=()=>dialog.close()
 dialog.oncancel=e=>{if(busy)e.preventDefault()}
 dialog.onclose=clear
 form.onsubmit=async e=>{
  e.preventDefault()
  if(busy)return
  const live=e.submitter!==$('draft')
  const body=$('postBody').value.trim(),title=$('postTitle').value.trim()
  const permission=$('permission').checked
  if(!title||live&&type==='issue'&&!body){status.textContent='Complete the title and newsletter text.';return}
  if(live&&type==='album'&&!photos.length){status.textContent='Add at least one photo to publish.';return}
  if(type==='winner'&&photos.length&&(live||photos[0].file)&&!permission){status.textContent='Confirm permission before sharing this photo.';return}
  if(!live&&$('draft').textContent==='Unpublish'&&!confirm('Remove this item from the website?'))return
  const payload={type,title,body,permission,live,id:row?.id,revision:row?.details.revision,entry:entryId,images:[]}
  const section=entryId?'giveaway':type,offset=page
  const controls=Array.from(form.elements).filter(el=>!el.disabled)
  busy=true;controls.forEach(el=>el.disabled=true)
  try{
   for(const p of photos){
    status.textContent='Preparing photo '+(payload.images.length+1)+' of '+photos.length
    payload.images.push(await sendPhoto(p))
   }
   status.textContent='Saving…'
   await call('publish',payload)
   dialog.close()
   notify(live?'Published on the website.':'Saved off the website.')
   await inbox(section,offset)
  }catch(err){if(dialog.open)status.textContent=err.message;else notify(err.message)}
  finally{busy=false;controls.forEach(el=>el.disabled=false)}
 }
 async function list(kind,area,current){
  const [label,create,,,,link]=config[kind]
  const bar=document.createElement('div'),h=document.createElement('h3'),a=document.createElement('a')
  h.textContent=label;a.href=link;a.className='link';a.textContent='View on website'
  bar.className='postButtons';bar.append(h,a,button('+ '+create,()=>open(kind)))
  area.append(bar)
  if(kind==='winner'){
   const hint=document.createElement('p')
   hint.textContent='Publish new entrants from Giveaway entries. Deleting their winner announcement here keeps the entry.'
   area.append(hint)
  }
  const {rows}=await call('publications',{type:kind})
  if(!current())return
  if(!rows.length){
   const empty=document.createElement('p')
   empty.textContent='No '+label.toLowerCase()+' created here yet.'
   area.append(empty)
  }
  for(const item of rows){
   const d=item.details,card=document.createElement('article')
   card.className='box postButtons'
   if(d.images.length){
    const img=new Image();img.src=d.images[0];img.loading='lazy';img.alt='';card.append(img)
   }
   const name=document.createElement('strong'),state=document.createElement('span')
   name.textContent=d.title
   state.textContent=(item.status==='Confirmed'?'Published':'Draft')+(kind==='album'?' · '+d.images.length+' photos':'')
   const edit=button(kind==='album'?'Edit / add photos':'Edit',()=>{
    if(item.linked)open('winner',null,{...item,details:{display:d.title,award:d.body,photo:d.images[0]}})
    else open(kind,item)
   })
   card.append(name,state,edit,deleteButton(item.linked?'award':kind,item,d.title))
   area.append(card)
  }
 }
 function entry(card,item,offset){
  const published=item.status==='Confirmed'
  card.append(button(published?'Edit or unpublish winner':'Publish winner',()=>open('winner',null,item,offset)))
  if(published)card.append(deleteButton('award',item,item.details.display,offset))
 }
 return {list,entry}
}
