import {createServer} from './server.js'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const key=randomUUID()
const server=createServer(createHash('sha256').update(key).digest())
server.listen(0,'127.0.0.1')
await new Promise(resolve=>server.once('listening',resolve))
const origin='http://127.0.0.1:'+server.address().port
const headers={Authorization:'Basic '+Buffer.from(key).toString('base64'),origin,'content-type':'application/json'}
const speak=(voice,extra={})=>fetch(origin+'/audio',{method:'POST',headers:{...headers,...extra},body:JSON.stringify({text:'Soya. Salom, dunyo.',voice})})
try{
 assert.equal((await fetch(origin+'/healthz')).status,200)
 assert.equal((await fetch(origin)).status,401)
 const page=await (await fetch(origin,{headers})).text()
 new Function(page.split('<script>')[1].split('</script>')[0])
 const rows=await (await fetch(origin+'/catalog',{headers})).json()
 console.log('Catalog',rows.length)
 assert.ok(rows.length>3200)
 assert.equal((await speak('Sardor',{origin:'https://example.com'})).status,403)
 assert.equal((await speak('unknown')).status,400)
 if(process.argv.includes('--live'))for(const v of ['Sardor','Madina']){
  const r=await speak(v)
  const buf=Buffer.from(await r.arrayBuffer())
  console.log(v,r.status,buf.length)
  assert.equal(r.status,200)
  assert.equal(buf[0],255)
 }
}finally{server.close()}
