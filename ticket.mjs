import woff from 'wawoff2'
import {PDFDocument,rgb} from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import {readFileSync} from 'node:fs'
import QRCode from 'qrcode'
// Literal URLs let Vercel trace both assets. Only PDF requests need them.
let fonts
async function loadFonts(){
 const head=readFileSync(new URL('./node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2',import.meta.url))
 const body=readFileSync(new URL('./node_modules/@fontsource/dm-sans/files/dm-sans-latin-700-normal.woff2',import.meta.url))
 return [Buffer.from(await woff.decompress(head)),Buffer.from(await woff.decompress(body))]
}
const ink=rgb(.085,.08,.075),paper=rgb(.992,.968,.917),muted=rgb(.36,.32,.29)
const accents=[rgb(1,.74,.18),rgb(1,.43,.29),rgb(.72,.88,.54),rgb(.95,.64,.76)]
export const qrImage=code=>QRCode.toBuffer(code,{margin:4,scale:12,errorCorrectionLevel:'Q'})
export async function ticket(o,s){
 if(o.state!=='paid'||!o.stripe_payment||!o.session?.startsWith('cs_live_')||!o.code)throw Error('Paid live order required')
 const pdf=await PDFDocument.create({updateMetadata:false})
 pdf.setTitle(s.title+' | Desi Comedy Live')
 pdf.registerFontkit(fontkit)
 fonts??=loadFonts().catch(error=>{fonts=undefined;throw error})
 const [head,body]=await Promise.all((await fonts).map(f=>pdf.embedFont(f,{subset:false})))
 const page=pdf.addPage([420,688])
 const accent=accents[Array.from(s.title).reduce((v,c)=>v+c.codePointAt(0),0)%4]
 const rect=(x,y,width,height,color)=>page.drawRectangle({x,y,width,height,color})
 const text=(str,x,y,size,font=body,color=ink)=>page.drawText(str,{x,y,size,font,color})
 const center=(str,y,size,font=body,color=ink)=>text(str,(420-font.widthOfTextAtSize(str,size))/2,y,size,font,color)
 function block(value,font,x,top,width,height,max,color){
  const safe=value.normalize('NFC').replace(/\s+/g,' ').trim()
  for(let size=max;size>=7;size--){
   const lines=[]
   let rest=safe
   while(rest){
    let n=rest.length
    while(n>1&&font.widthOfTextAtSize(rest.slice(0,n),size)>width)n--
    if(n<rest.length&&rest.lastIndexOf(' ',n)>n*.55)n=rest.lastIndexOf(' ',n)
    lines.push(rest.slice(0,n));rest=rest.slice(n).trimStart()
   }
   if(lines.length*size*1.2<=height){
    lines.forEach((line,i)=>text(line,x,top-size-i*size*1.2,size,font,color))
    return
   }
  }
 }
 rect(0,0,420,688,paper);rect(0,510,420,178,ink)
 rect(0,622,420,66,accent)
 page.drawCircle({x:41,y:655,size:19,color:ink})
 for(const x of [35,47])page.drawCircle({x,y:660,size:2,color:accent})
 page.drawSvgPath('M0 0 Q10 15 20 0 Z',{x:31,y:653,color:accent})
 text('DESI COMEDY LIVE!',70,645,22,head)
 const label='ADMIT ONE'
 text(label,394-body.widthOfTextAtSize(label,11),651,11)
 block(s.title.toUpperCase(),head,24,604,372,85,46,paper)
 const fmt=opts=>new Date(s.starts).toLocaleString('en-US',{...opts,timeZone:s.zone})
 text('DATE',24,481,10,body,muted);text('SHOWTIME',245,481,10,body,muted)
 text(fmt({weekday:'short',month:'short',day:'numeric',year:'numeric'}),24,455,17)
 block(fmt({hour:'numeric',minute:'2-digit',timeZoneName:'short'}),body,245,472,153,24,17,ink)
 text('VENUE',24,424,10,body,muted)
 block(s.venue,body,24,416,372,64,16,ink)
 rect(24,347,372,1,ink)
 text('GENERAL ADMISSION',24,321,13)
 const price=('PAID  ')+'$'+(s.cents/100).toFixed(2)
 text(price,396-body.widthOfTextAtSize(price,13),321,13)
 for(let x=0;x<420;x+=10)rect(x,297,5,1,muted)
 for(const x of [0,420])page.drawCircle({x,y:297,size:10,color:ink})
 center('SHOW THIS CODE AT THE DOOR',269,12)
 const image=await pdf.embedPng(await qrImage(o.code))
 page.drawImage(image,{x:115,y:69,width:190,height:190})
 center(o.code,55,11)
 rect(0,0,420,38,accent)
 center('Single entry only. Keep your ticket private.',14,11)
 return Buffer.from(await pdf.save())
}
