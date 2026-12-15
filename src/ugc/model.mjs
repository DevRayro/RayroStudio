export const DEFAULT_GROUP = '138785748'
export const MAX_PNG = 5 * 1024 * 1024
export const validId = id => typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))
export const validUUID = id => typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)

export function pngInfo(bytes) {
  const magic = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]
  if (bytes.length > MAX_PNG) throw Error('Le PNG dépasse 5 Mo.')
  if (bytes.length < 45 || magic.some((n,i) => n !== bytes[i])) throw Error('Sélectionne un fichier PNG valide.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16), height = view.getUint32(20)
  if (width < 1 || height < 1 || width > 1024 || height > 1024) throw Error('Utilise une texture de 1 à 1 024 pixels par côté.')
  return { width, height }
}

export function parseJob(data) { return validate(data, false) }
export function parseTransfer(data) { return validate(data, true) }
function validate(data, binary) {
  const { id, name, groupId, width, height, price, createdAt, scheduledAt, png, textureId, description } = data
  if (!validUUID(id)) throw Error('Identifiant de brouillon invalide.')
  if (typeof name !== 'string' || !name.trim() || name.length > 50 || /[\x00-\x1f]/.test(name)) throw Error('Le nom doit contenir 1 à 50 caractères.')
  if (typeof description !== 'string' || description.length > 1000) throw Error('La description dépasse 1 000 caractères.')
  if (!validId(groupId)) throw Error('Indique un ID de groupe Roblox valide.')
  if (price != null && (!Number.isSafeInteger(price) || price < 1 || price > 999999999)) throw Error('Le prix doit être un nombre entier positif.')
  if (![createdAt, scheduledAt].every(t => Number.isSafeInteger(t) && t >= 0 && t <= 253402300799999)) throw Error('Date invalide.')
  if (binary && 'png' in data) throw Error('PNG inattendu.')
  if (!binary && (typeof png !== 'string' || png.length > MAX_PNG * 4/3 + 30 || (png && !/^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/.test(png)))) throw Error('Données de texture invalides.')
  const hasPixels = binary ? !textureId : Boolean(png)
  if (hasPixels && ![width,height].every(x => Number.isInteger(x) && x >= 1 && x <= 1024)) throw Error('Dimensions de texture invalides.')
  if (typeof textureId !== 'string' || (textureId && !validId(textureId))) throw Error('Indique un ID Image Roblox valide.')
  if (!textureId && !hasPixels) throw Error('Ajoute un PNG ou un ID Image Roblox.')
  return { id, name: name.trim(), description, groupId, price: price ?? null, createdAt, scheduledAt, textureId, png, width: hasPixels ? width : 0, height: hasPixels ? height : 0 }
}

// A fixed prefix, one UTF-8 JSON line, and tightly packed RGBA8 pixels for
// EditableImage:WritePixelsBuffer. Already uploaded assets need no pixel copy.
export function packageJob(data, pixels) {
  const { png, ...meta } = parseJob(data)
  if (meta.textureId) {
    meta.width = meta.height = 0
    pixels = new Uint8Array()
  } else if (!ArrayBuffer.isView(pixels) || pixels.byteLength !== meta.width * meta.height * 4) {
    throw Error('Le nombre de pixels ne correspond pas à la texture.')
  }
  return new Blob(['RAYRO1\n', JSON.stringify(meta), '\n', pixels], {type:'application/octet-stream'})
}

export function localTime(t) {
  if (!t) return ''
  const d = new Date(t)
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0,16)
}
export function timeValue(value) {
  if (!value) return 0
  const t = new Date(value).getTime()
  if (!Number.isFinite(t) || localTime(t) !== value) throw Error('Cette heure locale est invalide.')
  return t
}
export function scheduleLabel(job, now = Date.now()) {
  return job.scheduledAt > now ? 'Prévu' : 'Prêt'
}
export function fileBase(job) {
  return job.name.replace(/[^\p{Letter}\p{Number} -]+/gu,'').trim().replace(/ +/g,'-') || 'Rayro'
}

// RFC 5545. Escape line breaks and punctuation in metadata from the user.
export function calendarEvent(job, now = Date.now()) {
  const text = s => s.replace(/\\/g,'\\\\').replace(/\r?\n|\r/g,'\\n').replace(/[,;]/g,'\\$&')
  const stamp = t => new Date(t).toISOString().replace(/[-:]/g,'').slice(0,15) + 'Z'
  const encoder = new TextEncoder()
  function fold(line) {
    let len = 0, out = ''
    for (const c of line) {
      const n = encoder.encode(c).length
      if (len + n > 75) { out += '\r\n '; len = 1 }
      out += c
      len += n
    }
    return out
  }
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//RayroStudio//UGC//FR','BEGIN:VEVENT',
    'UID:' + job.id + '@studio.rayro.moe','DTSTAMP:' + stamp(now),'DTSTART:' + stamp(job.scheduledAt),
    'DURATION:PT15M','SUMMARY:UGC • ' + text(job.name),
    'DESCRIPTION:Vérifier la préparation et la miniature dans Roblox Studio.',
    'BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY','DESCRIPTION:Ouvrir la place UGC dans Studio',
    'END:VALARM','END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n')
}
