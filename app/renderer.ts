import * as T from 'three'
import { framingAt, motionTime } from '../shared/motion'
import { backdropFrame } from '../shared/backdrop'
import { studioStops } from '../shared/stage'
import { avatar } from './r6'
import { slate, details } from './captions'
import { accessory } from './character'
import { baseModel, disposeTree, loadImage, getBytes } from './mesh'
import { fileUrl, textureUrl } from './state'
import { IntroLayer } from './intro'
import { leadOutfit, position, total, size, priceFor, type Film, type Clip } from './film'
type Frame = {
  box: T.Box3
  actor: Awaited<ReturnType<typeof avatar>>
  poster?: HTMLImageElement
  background?: HTMLImageElement
}
const rad = (degrees: number) => (degrees * Math.PI) / 180
function key(c: Clip) {
  return JSON.stringify([
    c.card,
    c.picture,
    c.backdrop?.file,
    c.skin,
    c.pants,
    c.top,
    c.torso,
    c.classicArms,
    c.arms,
    c.clothing,
    c.face,
    c.items,
  ])
}
export class Renderer {
  private opening = new IntroLayer()
  private ready = Promise.all([
    document.fonts.load('900 32px OutfitDisplay'),
    document.fonts.load('800 32px Manrope'),
  ])
  private gl: T.WebGLRenderer
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.05, 60)
  private scene = new T.Scene()
  private outfit?: Frame
  private activeKey = ''
  private cache = new Map<string, Frame>()
  private revision = 0
  private width = 0
  private height = 0
  private ctx: CanvasRenderingContext2D
  constructor(public canvas: HTMLCanvasElement) {
    this.gl = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    const key = new T.DirectionalLight(0xfff9f4, 1.76)
    key.position.set(-5, 8, 8)
    const rim = new T.DirectionalLight(0xfffaff, 2.1)
    rim.position.set(1, 4, -5)
    this.scene.add(new T.HemisphereLight(0xffffff, 0xdadef5, 1.98), key, rim)
    this.ctx = canvas.getContext('2d', { alpha: false })!
  }
  resize(w: number, h: number) {
    if (w === this.width && h === this.height) return
    this.canvas.width = this.width = w
    this.canvas.height = this.height = h
    this.gl.setSize(w, h, false)
  }
  has(clips: Clip[], index: number) {
    const c = clips[index]
    const scene = c.reveal ? leadOutfit(clips, index) : c
    return !!scene && this.cache.has(key(scene)) && (!c.reveal || this.opening.has(c.picture))
  }
  async prepare(c: Clip) {
    const stamp = key(c),
      r = ++this.revision
    if (stamp === this.activeKey && this.outfit) return
    let frame = this.cache.get(stamp)
    if (!frame) {
      const mask = c.items.find((i) => i.mode === 'mask'),
        texture = mask?.privateFile
          ? fileUrl(mask.privateFile)
          : mask?.texture
            ? textureUrl(mask.texture)
            : '',
        card = c.items.find((x) => x.mode === 'poster')
      const [model, img, poster, background] = await Promise.all([
        texture ? (mask?.modelFile ? getBytes(fileUrl(mask.modelFile)) : baseModel()) : undefined,
        texture ? loadImage(texture) : undefined,
        c.card && c.picture ? loadImage(c.picture) : card ? loadImage(card.image) : undefined,
        c.backdrop ? loadImage(fileUrl(c.backdrop.file)) : undefined,
      ])
      if (r !== this.revision) return
      const actor = await avatar(c, model, img)
      try {
        const layers = c.items.filter((i) => i.mode === 'layered')
        if (layers.length) {
          const { dress } = await import('./wardrobe')
          const surface = actor.surface
          // Dress inside-out. Keep the order the user chose within a category.
          const ranks: Record<number, number> = {
            64: 1,
            65: 2,
            66: 2,
            68: 3,
            69: 3,
            72: 4,
            67: 5,
            70: 6,
            71: 6,
          }
          layers.sort((a, b) => (ranks[a.kind] ?? 7) - (ranks[b.kind] ?? 7))
          for (let index = 0; index < layers.length; index++)
            await dress(actor.parts, layers[index], surface, index + 1 < layers.length, actor.classic)
        }
        for (const item of c.items) {
          if (item.mode === 'object') actor.parents[item.slot].add(await accessory(item))
          if (item.mode === 'rigid' && item.mount) {
            const anchor = actor.anchors.get(item.mount.anchor)
            if (!anchor) throw Error('This attachment does not exist on the R6.')
            const { mounted } = await import('./wardrobe')
            anchor.add(await mounted(item))
          }
        }
      } catch (e) {
        disposeTree(actor.root)
        throw e
      }
      if (r !== this.revision) {
        disposeTree(actor.root)
        return
      }
      frame = { actor, poster, background, box: new T.Box3().setFromObject(actor.root) }
      this.cache.set(stamp, frame)
    }
    if (this.outfit) this.scene.remove(this.outfit.actor.root)
    this.outfit = frame
    this.activeKey = stamp
    this.scene.add(frame.actor.root)
    this.cache.delete(stamp)
    this.cache.set(stamp, frame)
    if (this.cache.size > 5) {
      const first = this.cache.entries().next().value!
      disposeTree(first[1].actor.root)
      this.cache.delete(first[0])
    }
  }
  render(c: Clip, f: number, t: number, showFraming = false, behindIntro = false) {
    if (!this.outfit) return
    const { actor, poster, background, box } = this.outfit
    const ctx = this.ctx,
      w = this.width,
      h = this.height,
      u = Math.min(w, h)
    ctx.save()
    ctx.fillStyle = c.bg
    ctx.fillRect(0, 0, w, h)
    if (background && c.backdrop) {
      const { shade } = c.backdrop
      const area = backdropFrame(background.naturalWidth, background.naturalHeight, w, h, c.backdrop)
      ctx.drawImage(background, area.x, area.y, area.width, area.height, 0, 0, w, h)
      if (shade) {
        ctx.fillStyle = 'rgba(0,0,0,' + shade + ')'
        ctx.fillRect(0, 0, w, h)
      }
    } else if (c.back !== 'solid') {
      const g = ctx.createLinearGradient(0, 0, 0, h)
      for (const [at, color] of studioStops(c.bg)) g.addColorStop(at, color)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
      const glow = ctx.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, Math.max(w * 0.6, h * 0.5))
      glow.addColorStop(0, '#ffffff0f')
      glow.addColorStop(1, '#ffffff00')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      if (c.back === 'grid') {
        ctx.strokeStyle = '#ffffff60'
        ctx.lineWidth = u / 360
        ctx.beginPath()
        for (let x = (w / 2) % (0.1 * u); x < w; x += 0.1 * u) {
          ctx.moveTo(x, 0)
          ctx.lineTo(x, h)
        }
        for (let y = (h / 2) % (0.1 * u); y < h; y += 0.1 * u) {
          ctx.moveTo(0, y)
          ctx.lineTo(w, y)
        }
        ctx.stroke()
      }
    }
    const { progress, elapsed, edge } = motionTime(c, f)
    if (c.card) {
      slate(ctx, c, elapsed / c.duration, poster)
    } else {
      const {
        center: target,
        full: view,
        shadow: weight,
        angle,
        tilt,
      } = framingAt(c, progress, {
        width: w,
        height: h,
        floor: box.min.y,
        top: box.max.y,
        waist: actor.waist,
        span:
          2 *
          Math.hypot(
            Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
            c.turns || c.pose === 'spin' || c.destination || c.angle
              ? Math.max(Math.abs(box.min.z), Math.abs(box.max.z))
              : 0,
          ),
        labels: !!(c.code?.trim() || (c.showPrice && priceFor(c) !== null) || c.text),
      })
      // A low horizon keeps space for the code and the price, even with tall hair.
      const studio = c.focus === 'body' && !c.destination && h > w && c.back === 'gradient' && !background
      const full = studio ? Math.max(view, 9.78 / c.zoom, (box.max.y - box.min.y) / 0.565 / c.zoom) : view
      const center = studio ? (box.min.y + box.max.y) / 2 + full * 0.035 : target
      const distance = 16,
        halfWidth = (full * w) / h / 2
      Object.assign(this.camera, { left: -halfWidth, right: halfWidth, top: full / 2, bottom: -full / 2 })
      this.camera.updateProjectionMatrix()
      this.camera.position.set(0, center + Math.sin(rad(tilt)) * distance, distance * Math.cos(rad(tilt)))
      this.camera.lookAt(0, center, 0)
      actor.pose(progress, c.pose === 'idle' ? elapsed : t, c, angle)
      if (weight > 0 && (c.backdrop || c.back !== 'solid')) {
        const plane = new T.Vector3(0, 0, 0)
        this.camera.updateMatrixWorld()
        plane.project(this.camera)
        ctx.save()
        ctx.globalAlpha *= weight
        ctx.translate(w / 2, ((1 - plane.y) * h) / 2)
        const unit = h / full
        ctx.scale(unit, unit)
        function ellipse(x: number, y: number, rx: number, ry: number, strength: number) {
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(rx, ry)
          ctx.globalAlpha *= strength
          const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
          shadow.addColorStop(0, '#060311fa')
          shadow.addColorStop(0.42, '#070419ac')
          shadow.addColorStop(0.76, '#08051d40')
          shadow.addColorStop(1, '#08051d00')
          ctx.fillStyle = shadow
          ctx.fillRect(-1, -1, 2, 2)
          ctx.restore()
        }
        const lift = Math.max(0, actor.root.position.y)
        ellipse(0.24, -0.05, 2.85, 0.49, 0.64 - lift)
        ellipse(0.63, -0.09, 2.16, 0.25, 0.71 - lift)
        const yaw = actor.root.rotation.y
        for (const sign of [-1, 1])
          ellipse(
            sign * Math.cos(yaw) * 0.5,
            sign * Math.sin(yaw) * Math.sin(rad(tilt)) * 0.5,
            1.05,
            0.17,
            0.92 - lift * 1.6,
          )
        ctx.restore()
      }
      this.gl.render(this.scene, this.camera)
      ctx.drawImage(this.gl.domElement, 0, 0, w, h)
      if (poster) {
        const s = 0.26 * u,
          x = w - 0.31 * u,
          y = 0.06 * u
        ctx.save()
        ctx.fillStyle = '#fffe'
        ctx.shadowColor = '#20203930'
        ctx.shadowBlur = u * 0.035
        ctx.beginPath()
        ctx.roundRect(x, y, s, s, 0.04 * u)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.drawImage(poster, x + 0.02 * u, y + 0.02 * u, s - 0.04 * u, s - 0.04 * u)
        ctx.restore()
      }
      if (c.text && !behindIntro) {
        const x = w / 2,
          y =
            h *
            { top: 0.115, center: 0.5, bottom: c.showPrice && priceFor(c) !== null ? 0.942 : 0.887 }[
              c.textPos
            ]
        const fs = Math.min(u * 0.087, (w * 0.84) / Math.max(1, c.text.length * 0.59))
        ctx.save()
        ctx.font = '800 ' + fs + 'px Manrope, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 0.095 * fs
        ctx.lineJoin = 'round'
        ctx.strokeStyle = '#12122499'
        ctx.fillStyle = c.ink
        ctx.shadowBlur = 0.12 * fs
        ctx.shadowOffsetY = 0.05 * fs
        ctx.shadowColor = '#0c0b2590'
        ctx.strokeText(c.text, x, y, 0.88 * w)
        ctx.fillText(c.text, x, y, 0.88 * w)
        ctx.restore()
      }
      details(ctx, c, behindIntro)
    }
    if (!showFraming && edge < 0.18 && c.transition !== 'cut') {
      const a = 1 - edge / 0.18
      ctx.fillStyle = c.transition === 'fade' ? '#100e1d' : '#fff'
      if (c.transition === 'push') ctx.fillRect(progress < 0.5 ? 0 : w * (1 - a), 0, a * w, h)
      else {
        ctx.globalAlpha = a
        ctx.fillRect(0, 0, w, h)
      }
    }
    ctx.restore()
  }
  async present(clips: Clip[], index: number, fraction: number, time: number, framing = false) {
    const card = clips[index]
    const opening = card.reveal && card.card === 'intro'
    const scene = opening
      ? leadOutfit(clips, index) || { ...card, card: undefined, picture: '', text: '' }
      : card
    const preparation = this.prepare(scene)
    const token = this.revision
    const [, , picture] = await Promise.all([
      preparation,
      this.ready,
      opening ? this.opening.load(card.picture) : undefined,
    ])
    if (token !== this.revision) return
    if (opening) {
      const { progress } = motionTime(card, fraction)
      this.opening.draw(this.ctx, card, progress, picture, scene, () => this.render(scene, 0, 0, true, true))
    } else this.render(scene, fraction, time, framing)
  }
  async frame(film: Film, time: number) {
    const { index, fraction } = position(film, time)
    await this.present(film.clips, index, fraction, time)
  }
  release() {
    this.revision++
    for (const frame of this.cache.values()) disposeTree(frame.actor.root)
    this.cache.clear()
    this.gl.dispose()
    this.gl.forceContextLoss()
  }
}

export async function mixAudio(f: Film) {
  if (!f.audio) return
  const buffer = await fetch(fileUrl(f.audio.file)).then((res) => {
    if (!res.ok) throw Error('Audio track unavailable.')
    return res.arrayBuffer()
  })
  const ctx = new OfflineAudioContext(2, Math.round(total(f) * 48000), 48000)
  const src = ctx.createBufferSource(),
    gain = ctx.createGain()
  src.buffer = await ctx.decodeAudioData(buffer)
  src.loop = true
  const fade = Math.min(total(f) / 2, f.audio.fade ?? 0.3)
  gain.gain.value = f.audio.volume
  if (fade > 0) {
    gain.gain.setValueAtTime(0, 0)
    gain.gain.linearRampToValueAtTime(f.audio.volume, fade)
    gain.gain.setValueAtTime(f.audio.volume, total(f) - fade)
    gain.gain.linearRampToValueAtTime(0, total(f))
  }
  src.connect(gain)
  gain.connect(ctx.destination)
  src.start(0, f.audio.offset % src.buffer.duration)
  return ctx.startRendering()
}
export async function encode(
  film: Film,
  short: number,
  fps: number,
  publish: (n: number) => void,
  signal: AbortSignal,
) {
  await document.fonts.ready
  const media = await import('mediabunny')
  const [width, height] = size(film.format, short)
  const audio = await mixAudio(film)
  const canMP4 =
    (await media.canEncodeVideo('avc', { width, height })) &&
    (!audio || (await media.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 })))
  const codec = canMP4 ? 'avc' : (await media.canEncodeVideo('vp9', { width, height })) ? 'vp9' : 'vp8'
  if (
    !canMP4 &&
    (!(await media.canEncodeVideo(codec, { width, height })) ||
      (audio && !(await media.canEncodeAudio('opus'))))
  )
    throw Error('This device does not support this export. Try a smaller resolution or another browser.')
  const renderer = new Renderer(document.createElement('canvas'))
  renderer.resize(width, height)
  const target = new media.BufferTarget()
  const output = new media.Output({
    format: canMP4 ? new media.Mp4OutputFormat({ fastStart: 'in-memory' }) : new media.WebMOutputFormat(),
    target,
  })
  const video = new media.CanvasSource(renderer.canvas, {
    codec,
    bitrate: short >= 1080 ? 9500000 : 4800000,
    keyFrameInterval: 1,
  })
  output.addVideoTrack(video, { frameRate: fps })
  const sound = audio
    ? new media.AudioBufferSource({ codec: canMP4 ? 'aac' : 'opus', bitrate: 160000 })
    : undefined
  if (sound) output.addAudioTrack(sound)
  try {
    await output.start()
    const n = Math.ceil(total(film) * fps)
    if (audio && sound) {
      await sound.add(audio)
      sound.close()
    }
    for (let i = 0; i < n; i++) {
      signal.throwIfAborted()
      await renderer.frame(film, i / fps)
      await video.add(i / fps, 1 / fps)
      if (i % 4 === 0) {
        publish(i / n)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    video.close()
    await output.finalize()
    publish(1)
    return {
      blob: new Blob([target.buffer!], { type: canMP4 ? 'video/mp4' : 'video/webm' }),
      ext: canMP4 ? 'mp4' : 'webm',
    }
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  } finally {
    renderer.release()
  }
}
