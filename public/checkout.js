const $=id=>document.getElementById(id)
const id=new URLSearchParams(location.search).get('show')
const form=$('pay'),email=form.elements.email,pin=form.elements.pin,submit=form.querySelector('[type=submit]')
const {buyerName,phone}=form.elements
const lockDetails=locked=>{for(const input of [buyerName,phone,email])input.readOnly=locked}
let challenge='',cents
function notice(message,help=false){
 $('status').textContent=message
 $('help').hidden=!help
}
async function load(){
 const r=await fetch('/api/shows',{cache:'no-store'})
 if(!r.ok)throw Error('Could not load tickets. Please try again.')
 const data=await r.json()
 const s=data.shows.find(x=>x.id===id)
 if(!s)return notice('This event is no longer listed. Choose another show.',true)
 $('title').textContent=s.title
 $('cover').onerror=()=>{$('cover').onerror=null;$('cover').src='/live-33.jpg'}
 $('cover').src=s.poster||s.info?.images?.[0]||'/live-33.jpg'
 $('where').textContent=s.venue
 $('when').textContent=new Date(s.starts).toLocaleString('en-US',{timeZone:s.zone,dateStyle:'full',timeStyle:'short'})
 cents=s.cents
 $('total').textContent='$'+(cents/100).toFixed(2)
 $('summary').hidden=false
 if(Date.parse(s.starts)<=Date.now()+2100000)return notice('Ticket sales for this show have closed.')
 if(!s.released||(!s.remaining&&s.sold>=s.released))return notice('No tickets available in this release.')
 if(!data.live)return notice('Online payment is currently unavailable. Call for ticket options. No seat has been reserved.',true)
 form.hidden=false
 notice(s.remaining?'Enter your details to receive an email verification code.':'All seats are held. Enter your email to resume an existing checkout.')
}
$('reset').onclick=()=>{
 challenge='';lockDetails(false);pin.value=''
 $('code').hidden=pin.disabled=$('reset').hidden=true
 submit.textContent='Send verification code →'
 notice('Check your email address before requesting another code.')
 email.focus()
}
form.onsubmit=async e=>{
 e.preventDefault()
 if(submit.disabled)return
 submit.disabled=$('reset').disabled=true
 lockDetails(true)
 notice(challenge?'Checking your code…':'Sending your code…')
 try{
  const r=await fetch('/api/book',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,buyerName:buyerName.value.trim(),phone:phone.value.trim(),email:email.value.trim(),cents,pin:pin.value,challenge})})
  const out=await r.json()
  if(!r.ok){
   if(challenge&&(r.status>=500||r.status===429||r.status===409||out.error==='Request a new verification code.'))$('reset').onclick()
   throw Error(out.error||'Checkout failed. Please try again.')
  }
  if(out.verify&&out.challenge){
   challenge=out.challenge
   $('code').hidden=pin.disabled=$('reset').hidden=false
   pin.required=true;pin.focus()
   submit.textContent='Buy'
   notice('Enter the code we emailed you. It expires in 10 minutes.')
  }else if(out.url&&new URL(out.url).origin==='https://checkout.stripe.com'){
   notice('Opening Stripe…');location.assign(out.url)
  }else throw Error('Unable to start payment. Refresh the page.')
 }catch(err){notice(err.message,true)}
 finally{submit.disabled=$('reset').disabled=false;lockDetails(!!challenge)}
}
load().catch(()=>notice('Unable to load the show. Refresh or call the box office.',true))
