import {createHash,randomBytes} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
await mkdir('private',{recursive:true,mode:0o700})
const keyPath='private/RayroStudio.key'
const token=await readFile(keyPath,'utf8').catch(async()=>{
  const text=randomBytes(32).toString('base64url')
  await writeFile(keyPath,text,{mode:0o600,flag:'wx'})
  return text
})
if(!/^[a-zA-Z0-9_-]{43}$/.test(token))throw Error('Clé locale illisible')
await writeFile('access.js',"export const studioPublicKey='"+createHash('sha256').update(token).digest('hex')+"'\n")
