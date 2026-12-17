import http from 'node:http'
import {readFileSync} from 'node:fs'
import {createHash,timingSafeEqual} from 'node:crypto'
import {speech} from './speech.js'

const home=readFileSync('index.html')
const catalog=readFileSync('catalog.json')
const paths=new Set(JSON.parse(catalog).map(row=>row[1]))
const hash=Buffer.from(readFileSync('access.sha256','utf8').trim(),'hex')
let busy=0
export function createServer(expected=hash){
 return http.createServer(async(req,res)=>{
  function send(code,body='',type='text/plain; charset=utf-8'){
   res.writeHead(code,{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'})
   res.end(body)
  }
  try{
   if(req.url==='/healthz')return send(200,'ok')
   const token=req.headers.authorization?.match(/^Basic (.+)$/i)?.[1]||''
   const digest=createHash('sha256').update(Buffer.from(token,'base64')).digest()
   if(!timingSafeEqual(expected,digest)){
    res.setHeader('WWW-Authenticate','Basic realm="Soya"')
    return send(401)
   }
   const origin=(process.env.RENDER?'https://':'http://')+req.headers.host
   const u=new URL(req.url,origin)
   if(req.method==='GET'){
    if(u.pathname==='/')return send(200,home,'text/html; charset=utf-8')
    if(u.pathname==='/catalog')return send(200,catalog,'application/json')
    const path=u.searchParams.get('path')
    if(u.pathname!=='/novel'||!paths.has(path)||!path.startsWith('/shadow-slave/'))return send(404)
    const r=await fetch('https://novelfull.com'+path,{
     headers:{Accept:'text/html,application/xhtml+xml','Accept-Language':'en'},
     redirect:'manual',signal:AbortSignal.timeout(15000)
    }).catch(err=>{console.warn('Chapter network',err.cause?.code||err.name);throw err})
    res.setHeader('X-Chapter-Status',String(r.status))
    if(!r.ok)return send(502)
    const html=await r.text()
    return html.includes('chapter-content')?send(200,html):send(502)
   }
   if(req.method!=='POST'||req.url!=='/audio')return send(404)
   if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403)
   if(busy>=3)return send(429)
   let size=0
   const buffers=[]
   for await(const b of req){
    if((size+=b.length)>20000)return send(413)
    buffers.push(b)
   }
   busy++
   try{
    const result=await speech(new Request(u,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:Buffer.concat(buffers)}))
    return send(result.status,Buffer.from(await result.arrayBuffer()),result.headers.get('content-type')||'text/plain')
   }finally{busy--}
  }catch{send(502)}
 })
}
if(import.meta.main)createServer().listen(Number(process.env.PORT||10000),'0.0.0.0')

