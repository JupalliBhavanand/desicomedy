let cancel=()=>{}
let decoder
function loadDecoder(){
 if(!decoder)decoder=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='/jsqr.js'
  script.onload=()=>resolve(window.jsQR)
  script.onerror=()=>{decoder=null;reject(Error('Scanner unavailable'))}
  document.head.append(script)
 })
 return decoder
}
export function stopScanner(){cancel()}
export function mountScanner(form,notify){
 const area=document.createElement('div')
 area.innerHTML='<button type="button" class="btn black">Scan ticket QR</button><video muted playsinline hidden></video><small role="status"></small>'
 area.className='scanner'
 form.after(area)
 const [button,video,message]=area.children
 let active=false
 button.onclick=async()=>{
  if(active){stopScanner();return}
  stopScanner()
  active=true
  button.textContent='Stop camera'
  message.textContent='Allow camera access and point it at the ticket.'
  let stream
  const stop=()=>{
   active=false
   stream?.getTracks().forEach(track=>track.stop())
   video.srcObject=null;video.hidden=true
   button.textContent='Scan ticket QR';message.textContent=''
  }
  cancel=stop
  try{
   const decode=await loadDecoder()
   if(!active||!area.isConnected)return
   stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
   if(!active||!area.isConnected){stop();return}
   video.srcObject=stream;video.hidden=false
   await video.play()
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
   while(active&&area.isConnected){
    await new Promise(resolve=>setTimeout(resolve,180))
    if(!active||!video.videoWidth)continue
    canvas.width=Math.min(800,video.videoWidth)
    canvas.height=Math.round(canvas.width*video.videoHeight/video.videoWidth)
    ctx.drawImage(video,0,0,canvas.width,canvas.height)
    const frame=ctx.getImageData(0,0,canvas.width,canvas.height)
    const qr=decode(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'})
    if(!qr)continue
    if(!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(qr.data)){
     message.textContent='Not a Desi Comedy Live ticket. Try again.';continue
    }
    form.elements.code.value=qr.data
    stop()
    form.requestSubmit()
    return
   }
   stop()
  }catch{
   if(active){stop();notify('Camera unavailable. Enter the code printed below the QR.')}
  }
 }
}
window.addEventListener('pagehide',stopScanner)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScanner()})
