const form=document.getElementById('signup')
const kind=form.dataset.kind
const result=document.getElementById('result')
form.onsubmit=async event=>{
 event.preventDefault()
 const button=form.querySelector('button')
 button.disabled=true
 result.textContent='Submitting…'
 try{
  const response=await fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,...Object.fromEntries(new FormData(form))})})
  const data=await response.json()
  if(!response.ok||!data.ok){result.textContent=data.error||'Please try again.';return}
  form.reset()
  result.textContent=kind==='giveaway'?'You’re entered! Check this page for winners.':'Thanks for joining the newsletter!'
 }catch{result.textContent='We couldn’t confirm your submission. Please try again.'}
 finally{button.disabled=false}
}
async function winners(){
 const state=document.getElementById('state')
 try{
  const response=await fetch('/api/winners',{cache:'no-store'})
  if(!response.ok)throw Error()
  const data=await response.json()
  state.textContent=data.winners.length?'':'No winners announced yet. Check back here after the draw.'
  for(const name of data.winners){
   const item=document.createElement('li')
   item.textContent=name
   document.getElementById('list').append(item)
  }
 }catch{state.textContent='Couldn’t load winners. Please refresh to try again.'}
}
if(kind==='giveaway')winners()
