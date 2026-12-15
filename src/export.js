// Frame-accurate local export. No upload, screen-capture permission or microphone.
const HZ = 48_000
const AAC_RATE = 192_000
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const clamp = (n, limit) => Math.min(limit, Math.max(0, Number(n) || 0))
function check(signal) {
  if (signal?.aborted) throw new DOMException('Export annulé', 'AbortError')
}

// ISO BMFF writer for one AVCC track and optional 48 kHz stereo AAC-LC.
// Samples are interleaved by decode time. The index precedes the payload.
const bytes = (...values) => Uint8Array.of(...values)
const zeros = count => new Uint8Array(count)
const u16 = n => bytes(n >>> 8, n)
const text = s => new TextEncoder().encode(s)
function words(values) {
  const dst = zeros(values.length * 4)
  const view = new DataView(dst.buffer)
  values.forEach((v, i) => view.setUint32(i * 4, v))
  return dst
}
const u32 = (...values) => words(values)
function join(...parts) {
  const dst = zeros(parts.reduce((n, p) => n + p.length, 0))
  let cursor = 0
  for (const p of parts) {
    dst.set(p, cursor)
    cursor += p.length
  }
  return dst
}
const box = (name, ...parts) => join(u32(8 + parts.reduce((n, p) => n + p.length, 0)), text(name), ...parts)
const fullBox = (name, ...parts) => box(name, u32(0), ...parts)
const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30)

function audioEntry() {
  const desc = (tag, body) => join(bytes(tag, body.length), body)
  const config = desc(4, join(bytes(0x40, 0x15, 0, 0, 0), u32(AAC_RATE, AAC_RATE), desc(5, bytes(0x11, 0x90))))
  const stream = desc(3, join(u16(2), bytes(0), config, desc(6, bytes(2))))
  return box('mp4a', zeros(6), u16(1), zeros(8), u16(2), u16(16), zeros(4),
    u16(HZ), u16(0), fullBox('esds', stream))
}

function videoEntry({width, height, avcC}) {
  return box('avc1', zeros(6), u16(1), zeros(16), u16(width), u16(height),
    u32(72 << 16, 72 << 16, 0), u16(1), zeros(32), u16(24), u16(0xffff), box('avcC', avcC))
}

function track({samples, scale, duration, lead, width = 0, height = 0, avcC}, ms, base) {
  const picture = !!width
  const header = box('tkhd', u32(3, 0, 0, picture ? 1 : 2, 0, ms), zeros(12),
    u16(picture ? 0 : 256), u16(0), matrix, u32(width << 16, height << 16))
  // Trim codec delay and final padding, including incomplete last frames.
  const edits = box('edts', fullBox('elst', u32(1, ms, lead, 65536)))
  const timing = fullBox('mdhd', u32(0, 0, scale, samples.length * duration), u16(0x55c4), u16(0))
  const handler = fullBox('hdlr', u32(0), text(picture ? 'vide' : 'soun'), zeros(12), text('RayroStudio\0'))
  const media = picture ? box('vmhd', u32(1), zeros(8)) : fullBox('smhd', u32(0))
  const data = box('dinf', fullBox('dref', u32(1), box('url ', u32(1))))
  const entries = picture ? videoEntry({width, height, avcC}) : audioEntry()
  const sync = [], runs = []
  if (picture) samples.forEach((packet, index) => {
    if (packet.key) sync.push(index + 1)
    // Quality encoders can reorder frames. Keep decode order in mdat and
    // restore presentation order using non-negative composition offsets.
    const offset = (packet.index - index) * duration + lead
    if (runs.at(-1) === offset) runs[runs.length - 2]++
    else runs.push(1, offset)
  })
  const table = box('stbl',
    fullBox('stsd', u32(1), entries),
    fullBox('stts', u32(1, samples.length, duration)),
    runs.length > 2 ? fullBox('ctts', u32(runs.length / 2), words(runs)) : zeros(0),
    picture ? fullBox('stss', u32(sync.length), words(sync)) : zeros(0),
    fullBox('stsc', u32(1, 1, 1, 1)),
    fullBox('stsz', u32(0, samples.length), words(samples.map(p => p.data.length))),
    fullBox('stco', u32(samples.length), words(samples.map(p => p.offset + base))))
  return box('trak', header, edits, box('mdia', timing, handler, box('minf', media, data, table)))
}

function mp4(video, audio, seconds) {
  const tracks = audio ? [video, audio] : [video]
  const ms = Math.round(seconds * 1000)
  const packets = []
  for (const t of tracks) t.samples.forEach((p, i) => {
    p.time = (i * t.duration - t.lead) / t.scale
    packets.push(p)
  })
  packets.sort((a, b) => a.time - b.time)
  let size = 8
  for (const p of packets) {
    p.offset = size
    size += p.data.length
  }
  const file = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'))
  const header = fullBox('mvhd', u32(0, 0, 1000, ms, 65536), u16(256), zeros(10), matrix, zeros(24), u32(tracks.length + 1))
  const movie = base => box('moov', header, ...tracks.map(t => track(t, ms, base)))
  const base = file.length + movie(0).length
  if (size + base > 0xffffffff) throw new Error('Export trop volumineux. Raccourcis le montage.')
  return new Blob([file, movie(base), u32(size), text('mdat'), ...packets.map(p => p.data)], {type: 'video/mp4'})
}

function copyPacket(chunk) {
  const data = new Uint8Array(chunk.byteLength)
  chunk.copyTo(data)
  return {data, timestamp: chunk.timestamp, key: chunk.type === 'key'}
}

async function encode(config, Type, accept, render, signal) {
  let failure
  const encoder = new Type({
    error(error) { failure = error },
    output(chunk, metadata) {
      try { accept(copyPacket(chunk), metadata) }
      catch (error) { failure = error }
    }
  })
  function verify() {
    check(signal)
    if (failure) throw failure
  }
  async function ready() {
    verify()
    const start = performance.now()
    while (encoder.encodeQueueSize > 4) {
      if (performance.now() - start > 20_000) throw new Error('Encodeur indisponible')
      await wait(4)
      verify()
    }
  }
  const cancel = () => { if (encoder.state !== 'closed') encoder.close() }
  signal?.addEventListener('abort', cancel, {once: true})
  try {
    verify()
    encoder.configure(config)
    await render(encoder, ready)
    verify()
    let timer
    try {
      await Promise.race([
        encoder.flush(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Encodeur sans réponse')), 30_000)
        })
      ])
    } finally { clearTimeout(timer) }
    verify()
  } finally {
    signal?.removeEventListener('abort', cancel)
    cancel()
  }
}

async function audioTrack(job, config) {
  const {buffer, offset, seconds, volume, fade, signal} = job
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left
  const start = Math.round(offset * HZ)
  const length = Math.round(seconds * HZ)
  const ramp = Math.round(fade * HZ)
  const samples = []
  await encode(config, AudioEncoder, packet => samples.push(packet), async (encoder, ready) => {
    for (let first = 0; first < length; first += 4096) {
      await ready()
      const count = Math.min(4096, length - first)
      const data = new Float32Array(count * 2)
      for (let i = 0; i < count; i++) {
        const n = first + i, j = (n + start) % buffer.length
        const gain = volume * (ramp ? Math.min(1, n / ramp, (length - 1 - n) / ramp) : 1)
        data[i] = gain * left[j]
        data[count + i] = gain * right[j]
      }
      const block = new AudioData({format: 'f32-planar', sampleRate: HZ, numberOfChannels: 2,
        numberOfFrames: count, timestamp: Math.round(first * 1e6 / HZ), data})
      try { encoder.encode(block) } finally { block.close() }
    }
  }, signal)
  if (!samples.length || samples.length * 1024 < length - 1023) throw new Error('Piste AAC incomplète')
  // Some encoders report priming with a negative timestamp.
  const lead = Math.max(0, Math.min(samples.length * 1024 - length, Math.round(-samples[0].timestamp * HZ / 1e6)))
  return {samples, scale: HZ, duration: 1024, lead}
}

async function offline(job) {
  const {canvas, seconds, fps, bitrate, signal, progress, draw} = job
  const {width, height} = canvas
  const audioConfig = {codec: 'mp4a.40.2', sampleRate: HZ, numberOfChannels: 2, bitrate: AAC_RATE}
  if (job.buffer && (!globalThis.AudioEncoder || !(await AudioEncoder.isConfigSupported(audioConfig)).supported)) return
  let config
  for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) {
    const candidate = {codec, width, height, bitrate, framerate: fps, latencyMode: 'quality', avc: {format: 'avc'}}
    if ((await VideoEncoder.isConfigSupported(candidate)).supported) {
      config = candidate
      break
    }
  }
  if (!config) return
  progress(0, 'mp4')
  const audio = job.buffer ? await audioTrack(job, audioConfig) : null
  const samples = []
  const count = Math.ceil(seconds * fps - 1e-8)
  let avcC, lead = 0
  function accept(packet, metadata) {
    if (metadata?.decoderConfig?.description) {
      const desc = new Uint8Array(metadata.decoderConfig.description)
      if (avcC && (desc.length !== avcC.length || desc.some((b, i) => avcC[i] !== b))) throw new Error('Profil AVC instable')
      avcC = desc.slice()
    }
    packet.index = Math.round(packet.timestamp * fps / 1e6)
    lead = Math.max(lead, samples.length - packet.index)
    samples.push(packet)
  }
  await encode(config, VideoEncoder, accept, async (encoder, ready) => {
    for (let i = 0; i < count; i++) {
      // Yield regularly even when accelerated encoding outpaces rendering.
      if (i % 6 === 0) {
        progress(i / count, 'mp4')
        await wait(0)
      }
      await ready()
      draw(i / fps)
      const timestamp = Math.round(i * 1e6 / fps)
      const frame = new VideoFrame(canvas, {timestamp, duration: Math.round((i + 1) * 1e6 / fps) - timestamp, alpha: 'discard'})
      try { encoder.encode(frame, {keyFrame: i % (2 * fps) === 0}) } finally { frame.close() }
    }
  }, signal)
  if (!avcC?.length || samples.length !== count || !samples[0].key ||
      samples.some(p => p.index < 0 || p.index >= count) || new Set(samples.map(p => p.index)).size !== count) {
    throw new Error('Piste AVC incomplète')
  }
  const video = {samples, width, height, avcC, scale: fps * 1000, duration: 1000, lead: lead * 1000}
  return {blob: mp4(video, audio, seconds), extension: 'mp4'}
}

// Fallback for browsers without H.264 or AAC encoders exposed to WebCodecs.
async function realtime(job) {
  const {canvas, signal, progress, ctx, buffer} = job
  if (!globalThis.MediaRecorder || !canvas.captureStream) throw new Error('Export vidéo indisponible. Essaie Chrome sur ordinateur.')
  check(signal)
  progress(0, 'realtime')
  if (ctx && ctx.state !== 'running') {
    await Promise.race([ctx.resume(), wait(2000)])
    if (ctx.state !== 'running') throw new Error('Autorise la lecture audio et relance l’export.')
  }
  const types = [
    'video/mp4;codecs=avc1.64002a' + (buffer ? ',mp4a.40.2' : ''),
    'video/mp4;codecs=avc1.42E02A' + (buffer ? ',mp4a.40.2' : ''),
    'video/mp4',
    'video/webm;codecs=vp9' + (buffer ? ',opus' : ''),
    'video/webm;codecs=vp8' + (buffer ? ',opus' : ''),
    'video/webm'
  ]
  // A positive capability check can still fail at start (e.g. unavailable
  // hardware). Only retry recorder errors, never rendering failures.
  let failure
  for (const mimeType of types) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue
    check(signal)
    try { return await record(job, mimeType) }
    catch (error) {
      if (!(error instanceof RecorderError)) throw error
      failure = error
    }
  }
  throw failure || new Error('Aucun format vidéo compatible.')
}

class RecorderError extends Error {
  constructor(cause) { super('Échec de l’enregistrement. Essaie une résolution plus petite.', {cause}) }
}

async function record(job, mimeType) {
  const {canvas, draw, seconds, fps, bitrate, signal, progress, ctx, buffer, volume, fade, offset} = job
  draw(0)
  const stream = canvas.captureStream(fps)
  let source, recorder, raf, gain
  try {
    if (ctx) {
      source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      gain = ctx.createGain()
      const destination = ctx.createMediaStreamDestination()
      source.connect(gain).connect(destination)
      stream.addTrack(destination.stream.getAudioTracks()[0])
    }
    try { recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: AAC_RATE}) }
    catch (error) { throw new RecorderError(error) }
    const chunks = []
    let cancel, visibility
    try {
      await new Promise((resolve, reject) => {
        cancel = () => reject(new DOMException('Export annulé', 'AbortError'))
        visibility = () => {
          if (document.hidden) reject(new Error('Garde cet onglet visible pendant l’export en temps réel.'))
        }
        signal?.addEventListener('abort', cancel, {once: true})
        document.addEventListener('visibilitychange', visibility)
        check(signal)
        if (document.hidden) return visibility()
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
        recorder.onerror = e => reject(new RecorderError(e.error))
        recorder.onstop = resolve
        try { recorder.start() }
        catch (error) { return reject(new RecorderError(error)) }
        const t0 = performance.now()
        if (ctx) {
          const t = ctx.currentTime
          gain.gain.setValueAtTime(fade ? 0 : volume, t)
          if (fade) {
            gain.gain.linearRampToValueAtTime(volume, t + fade)
            if (fade * 2 < seconds) gain.gain.setValueAtTime(volume, t + seconds - fade)
            gain.gain.linearRampToValueAtTime(0, t + seconds)
          }
          source.start(t, offset)
          source.stop(t + seconds)
        }
        let last = -1
        function tick() {
          try {
            const elapsed = (performance.now() - t0) / 1000
            if (elapsed >= seconds) return recorder.stop()
            const frame = Math.floor(elapsed * fps)
            if (frame !== last) {
              draw(frame / fps)
              stream.getVideoTracks()[0].requestFrame?.()
              progress(elapsed / seconds, 'realtime')
              last = frame
            }
            raf = requestAnimationFrame(tick)
          } catch (error) { reject(error) }
        }
        tick()
      })
    } finally {
      signal?.removeEventListener('abort', cancel)
      document.removeEventListener('visibilitychange', visibility)
    }
    if (!chunks.length) throw new RecorderError()
    const type = (recorder.mimeType || mimeType).split(';')[0]
    return {blob: new Blob(chunks, {type}), extension: type === 'video/mp4' ? 'mp4' : 'webm'}
  } finally {
    cancelAnimationFrame(raf)
    if (recorder?.state === 'recording') recorder.stop()
    source?.disconnect()
    gain?.disconnect()
    stream.getTracks().forEach(track => track.stop())
  }
}

/**
 * Draws the complete timeline, starting at t=0. music is a File or Blob.
 * The offset applies to the first play. The track loops from the start.
 * Progress reports (fraction, 'mp4' | 'realtime') including fallback.
 */
export async function exportVideo({canvas, draw, seconds, fps = 60, music, offset = 0, volume = 1, fade = 0, signal, progress = () => {}}) {
  check(signal)
  if (!(seconds > 0 && Number.isFinite(seconds)) || !Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error('Durée ou fréquence invalide.')
  const bitrate = Math.round(Math.max(4e6, canvas.width * canvas.height * fps * 0.145))
  let ctx, buffer, renderError
  try {
    if (music && volume > 0) {
      ctx = new AudioContext({sampleRate: HZ})
      ctx.resume().catch(() => {})
      try { buffer = await ctx.decodeAudioData(await music.arrayBuffer()) }
      catch { throw new Error('Piste audio illisible. Essaie un fichier MP3 ou WAV.') }
      offset = Math.max(0, Number(offset) || 0) % buffer.duration
      check(signal)
    }
    const job = {
      canvas, seconds, fps, signal, progress, offset, bitrate, buffer, ctx,
      volume: clamp(volume, 1), fade: clamp(fade, seconds / 2),
      draw(t) {
        try { draw(t) }
        catch (error) { renderError = error; throw error }
      }
    }
    let result
    if (globalThis.VideoEncoder && globalThis.VideoFrame && (!buffer || buffer.sampleRate === HZ)) {
      try { result = await offline(job) }
      catch (error) {
        check(signal)
        if (renderError || error.name === 'SecurityError') throw error
        console.warn('Encodage hors ligne indisponible, passage au temps réel.', error)
      }
    }
    const mode = result ? 'mp4' : 'realtime'
    if (!result) result = await realtime(job)
    check(signal)
    progress(1, mode)
    return result
  } finally {
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => {})
  }
}
