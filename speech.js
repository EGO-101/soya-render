import WebSocket from 'ws'
import speechLib from './speech-lib.js'

function openSpeech(url){
 return new Promise((resolve,reject)=>{
  const ws=new WebSocket(url.href.replace('https:', 'wss:'),{handshakeTimeout:10000})
  ws.on('error',reject)
  ws.once('unexpected-response',(_,res)=>{
   res.resume()
   resolve({status:res.statusCode,headers:new Headers(res.headers)})
  })
  ws.once('open',()=>resolve({status:101,webSocket:ws}))
 })
}
export async function speech(req){
 if(req.method!=='POST'||req.headers.get('Origin')!==new URL(req.url).origin||req.headers.get('Content-Type')!=='application/json')return new Response(null,{status:403})
 if(Number(req.headers.get('content-length'))>20000)return new Response(null,{status:413})
 const {text,voice,rate=0,pitch=0}=await req.json().catch(()=>null)||{}
 if(typeof text!=='string'||!text.trim()||text.length>4000||!['Sardor','Madina'].includes(voice)||![pitch,rate].every(n=>Number.isInteger(n)&&Math.abs(n)<=15))return new Response(null,{status:400})
 const uid=()=>crypto.randomUUID().replaceAll('-','')
 const endpoint=new URL('https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1')
 endpoint.search=new URLSearchParams({'Ocp-Apim-Subscription-Key':speechLib.TRUSTED_CLIENT_TOKEN,'Sec-MS-GEC':await speechLib.generateSecMsGecToken_V2(),'Sec-MS-GEC-Version':speechLib.SEC_MS_GEC_VERSION_V2})
 const xml=text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const sign=n=>n>=0?'+'+n:String(n)
 const ssml=`<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="uz-UZ"><voice name="Microsoft Server Speech Text to Speech Voice (uz-UZ, ${voice}Neural)"><prosody pitch="${sign(pitch)}Hz" rate="${sign(rate)}%" volume="+0%">${xml}</prosody></voice></speak>`
 let socket,timer
 try{
  const connect=()=>openSpeech(endpoint)
  let res=await connect()
  if(res.status===429){
   const delay=Number(res.headers.get('retry-after')||2)
   if(delay>=0&&delay<=6){
    await new Promise(done=>setTimeout(done,Math.max(2,delay)*1000))
    res=await connect()
   }
  }
  socket=res.webSocket
  if(!socket){console.warn('Speech handshake',res.status);return new Response('Handshake '+res.status,{status:502})}
  socket.binaryType='arraybuffer'

  const frames=[],decoder=new TextDecoder()
  const blob=await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('timeout')),30000)
   socket.addEventListener('error',()=>reject(Error('connection')))
   socket.addEventListener('close',()=>reject(Error('close')))
   socket.addEventListener('message',({data})=>{
    if(typeof data==='string'){
     if(data.includes('Path:turn.end'))frames.length?resolve(new Blob(frames,{type:'audio/mpeg'})):reject(Error('empty'))
     return
    }
    if(data.byteLength<3)return
    const i=new DataView(data).getUint16(0)+2
    if(i<data.byteLength&&decoder.decode(data.slice(2,i)).includes('Path:audio'))frames.push(data.slice(i))
   })
   const now=new Date().toUTCString()
   const config={context:{synthesis:{audio:{metadataoptions:{sentenceBoundaryEnabled:'false',wordBoundaryEnabled:'false'},outputFormat:'audio-24khz-48kbitrate-mono-mp3'}}}}
   socket.send('X-Timestamp:'+now+'\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n'+JSON.stringify(config)+'\r\n')
   socket.send('X-RequestId:'+uid()+'\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:'+now+'\r\nPath:ssml\r\n\r\n'+ssml)
  })
  return new Response(blob,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'private, no-store'}})
 }catch(e){
  const reason=['empty','timeout','connection','close'].includes(e.message)?e.message:'transport'
  console.warn('Speech unavailable',reason)
  return new Response(reason,{status:502})
 }finally{clearTimeout(timer);try{socket?.terminate()}catch{}}
}


