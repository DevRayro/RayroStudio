import {group, parseSales, sale} from './core.mjs'
const utf8 = new TextEncoder()
const decode = buffer => new TextDecoder().decode(buffer)
const limit = 64 * 1024 * 1024

// Read a single Roblox CSV in memory, never extract file paths to disk.
export async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = i => view.getUint16(i,true), u32 = i => view.getUint32(i,true)
  let end = bytes.length-22
  while (end >= Math.max(0,bytes.length-65557) && u32(end) !== 0x06054b50) --end
  if (end < Math.max(0,bytes.length-65557) || u16(end+10)!==1) throw Error('ZIP attendu avec un seul CSV Roblox.')
  const directory = u32(end+16)
  if (u32(directory)!==0x02014b50 || u16(directory+8)&1) throw Error('Archive ZIP invalide ou protégée.')
  const method = u16(directory+10), length = u32(directory+20), outputSize = u32(directory+24)
  const name = decode(bytes.subarray(directory+46,directory+46+u16(directory+28)))
  const local = u32(directory+42)
  if (!/\.csv$/i.test(name) || u32(local)!==0x04034b50 || outputSize > limit) throw Error('CSV absent ou trop volumineux dans le ZIP.')
  const start = local+30+u16(local+26)+u16(local+28)
  const compressed = bytes.subarray(start,start+length)
  if (compressed.length !== length) throw Error('ZIP incomplet.')
  let output
  if (method === 0) output = compressed
  else if (method === 8) {
    let unzipper
    try { unzipper = new DecompressionStream('deflate-raw') }
    catch { throw Error('Décompresse le ZIP puis choisis le CSV.') }
    const reader = new Blob([compressed]).stream().pipeThrough(unzipper).getReader()
    output = new Uint8Array(outputSize)
    let offset = 0
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      if (value.length+offset>outputSize) { await reader.cancel(); throw Error('Taille de ZIP invalide.') }
      output.set(value,offset)
      offset += value.length
    }
    if (offset!==outputSize) throw Error('ZIP incomplet.')
  } else throw Error('Compression non reconnue. Décompresse le ZIP avant import.')
  let crc = -1
  for (const byte of output) {
    crc ^= byte
    for (let bit = 0; bit<8; bit++) crc = (crc>>>1) ^ ((crc&1)?0xedb88320:0)
  }
  if (output.length!==outputSize || (~crc>>>0)!==u32(directory+16)) throw Error('ZIP endommagé.')
  return {name, bytes:output}
}

const magic = 'RAYSALE1', gzipMagic = 'RAYSALE2'
async function keyFor(password,salt) {
  const key = await crypto.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000}, key,
    {name:'AES-GCM',length:256}, false, ['encrypt','decrypt'])
}
export async function backup(rows, password) {
  if (password.length < 12) throw Error('Choisis une phrase secrète de 12 caractères minimum.')
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const payload = utf8.encode(JSON.stringify({group,rows}))
  if (payload.length > 4*limit-52) throw Error('Historique trop grand pour un transfert chiffré.')
  const compress = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'
  const content = compress
    ? await new Response(new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
    : payload
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv}, await keyFor(password,salt), content)
  return new Blob([compress?gzipMagic:magic,salt,iv,data],{type:'application/octet-stream'})
}
export async function restore(bytes,password) {
  const version = decode(bytes.subarray(0,8))
  if (![magic,gzipMagic].includes(version)) throw Error('Sauvegarde RayroStudio non reconnue.')
  let data
  try {
    data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(24,36)},
      await keyFor(password,bytes.slice(8,24)), bytes.slice(36))
  } catch { throw Error('Phrase secrète incorrecte ou sauvegarde endommagée.') }
  if (version===gzipMagic) {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    const chunks=[]
    let length=0
    for (;;) {
      const {done,value} = await reader.read()
      if (done) break
      length+=value.byteLength
      if (length>4*limit) { await reader.cancel(); throw Error('Sauvegarde trop volumineuse.') }
      chunks.push(value)
    }
    data=await new Blob(chunks).arrayBuffer()
  }
  const contents = JSON.parse(decode(data))
  if (contents.group !== group || !Array.isArray(contents.rows)) throw Error('Groupe inattendu dans la sauvegarde.')
  const rows = contents.rows.map(sale)
  if (rows.some(r=>!r)) throw Error('Sauvegarde incomplète.')
  return {rows,invalid:0}
}
export async function readSales(file,password='') {
  const encrypted = /\.rayro$/i.test(file.name)
  if (file.size > (encrypted ? 4*limit : limit)) throw Error('Fichier trop volumineux.')
  let name = file.name, bytes = new Uint8Array(await file.arrayBuffer())
  if (encrypted) return restore(bytes,password)
  if (/\.zip$/i.test(name)) ({name,bytes} = await unzip(bytes))
  if (!/\.csv$/i.test(name)) throw Error('Choisis un CSV, un ZIP Roblox ou une sauvegarde .rayro.')
  const account = name.match(/Sales_(Group|User)(\d+)/i)
  if (account && (account[1].toLowerCase() !== 'group' || account[2] !== group)) throw Error('Ce relevé ne concerne pas japannn.')
  return parseSales(decode(bytes))
}
