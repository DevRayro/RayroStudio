// All gestures stay local until a single pointer is released without moving.
// Frame coordinates can change when a Roblox dialog resizes or is replaced.
type Point = { x: number; y: number }
type Rect = Point & { width: number; height: number }
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const limitZoom = (scale: number) => Math.max(1, Math.min(5, Math.round(scale * 100) / 100))
export function imagePoint(scene: Rect, image: Rect, p: Point) {
  return {
    x: (p.x - image.x) / image.width,
    y: (p.y - image.y) / image.height,
    localX: p.x - scene.x,
    localY: p.y - scene.y,
  }
}
export function localScroll(anchor: ReturnType<typeof imagePoint>, imageWidth: number, imageHeight: number) {
  return {
    x: Math.max(0, anchor.x * imageWidth - anchor.localX),
    y: Math.max(0, anchor.y * imageHeight - anchor.localY),
  }
}
export function remotePoint(image: Rect, naturalWidth: number, naturalHeight: number, p: Point) {
  if (!image.width || !image.height || !naturalWidth || !naturalHeight) return
  const x = (p.x - image.x) / image.width,
    y = (p.y - image.y) / image.height
  if (!(x >= 0 && y >= 0 && x < 1 && y < 1)) return
  return { x: Math.floor(naturalWidth * x), y: Math.floor(naturalHeight * y) }
}
type Tap = Point & { t: number; id: number; context: string }
export class Gesture {
  private fingers = new Map<number, Point>()
  private tap?: Tap
  private pair?: { anchor: ReturnType<typeof imagePoint>; zoom: number; distance: number }
  private single?: { start: Point; scroll: Point }
  clear() {
    this.fingers.clear()
    this.pair = undefined
    this.single = undefined
    this.tap = undefined
  }
  begin(
    id: number,
    p: Point,
    context: string,
    t: number,
    scroll: Point,
    scene: Rect,
    image: Rect,
    zoom: number,
  ) {
    if (this.fingers.has(id)) return
    this.fingers.set(id, p)
    if (this.fingers.size === 1) {
      this.single = { start: p, scroll }
      this.tap = { id, t, ...p, context }
    } else {
      this.tap = undefined
      this.single = undefined
      if (this.fingers.size === 2) {
        const [a, b] = this.fingers.values()
        this.pair = { anchor: imagePoint(scene, image, mid(a, b)), zoom, distance: Math.max(2, gap(a, b)) }
      }
    }
  }
  move(id: number, p: Point, scene: Rect, fit: number, aspect: number) {
    if (!this.fingers.has(id)) return
    this.fingers.set(id, p)
    if (this.tap && gap(p, this.tap) > 8) this.tap = undefined
    if (this.pair && this.fingers.size === 2 && fit > 0 && aspect > 0) {
      const [a, b] = this.fingers.values(),
        point = mid(a, b)
      const zoom = limitZoom((this.pair.zoom * gap(a, b)) / this.pair.distance)
      const anchor = { ...this.pair.anchor, localX: point.x - scene.x, localY: point.y - scene.y }
      const pos = localScroll(anchor, fit * zoom, (fit * zoom) / aspect)
      return { zoom, ...pos }
    }
    if (!this.tap && this.single && this.fingers.size === 1) {
      return {
        x: this.single.scroll.x + this.single.start.x - p.x,
        y: this.single.scroll.y + this.single.start.y - p.y,
      }
    }
  }
  end(id: number, p: Point, context: string, t: number) {
    const start = this.tap
    if (!this.fingers.delete(id)) return
    if (this.pair) {
      this.clear()
      return
    }
    this.single = undefined
    this.tap = undefined
    if (!start || start.id !== id || start.context !== context || gap(start, p) > 8 || t - start.t > 3500)
      return
    return t - start.t >= 490 ? 'menu' : 'tap'
  }
}

// The guest issues a new sequence number on window, size, position or crop
// changes. Control commands do not click or type into an application.
export function addressed(cmd: string, context: number | undefined, painted: number | undefined) {
  if (['view', 'open', 'browser', 'focus', 'keyboard'].includes(cmd)) return cmd
  // A session started on a previous deployment may not advertise this protocol yet.
  if (context === undefined) return cmd
  if (!Number.isSafeInteger(context) || context < 1 || painted !== context) return ''
  return '@' + context + ' ' + cmd
}
export function magnify(
  rect: unknown,
  width: number,
  height: number,
  fit: number,
  screenW: number,
  screenH: number,
) {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isSafeInteger)) return
  const [x, y, w, h] = rect
  if (!(
    fit > 0 &&
    width > 0 &&
    height > 0 &&
    screenW > 0 &&
    screenH > 0 &&
    x >= 0 &&
    y >= 0 &&
    w >= 48 &&
    h >= 32 &&
    x + w <= width &&
    y + h <= height
  ))
    return
  const scale = limitZoom((0.94 * Math.min(screenW / w, screenH / h) * width) / fit)
  if (scale <= 1.05) return
  const center = { x: (x + w / 2) / width, y: (y + h / 2) / height, localX: screenW / 2, localY: screenH / 2 }
  const scroll = localScroll(center, fit * scale, (fit * scale * height) / width)
  return { zoom: scale, ...scroll }
}

// Preserve rapid taps only on a visible OS keyboard. Ordinary clicks (including
// any action in Studio) get a single pending slot and are never replayed.
export function pointerCommand(cmd: string, p: Point, keypad: unknown) {
  const box =
    Array.isArray(keypad) && keypad.length === 4 && keypad.every(Number.isSafeInteger) ? keypad : undefined
  if (box && p.x >= box[0] && p.y >= box[1] && p.x < box[0] + box[2] && p.y < box[1] + box[3]) {
    if (cmd !== 'tap') return ''
    cmd = 'keytap'
  }
  return cmd + ' ' + p.x + ' ' + p.y
}

export class PendingCommands {
  private entries: { cmd: string; time: number; context: string }[] = []
  get count() {
    return this.entries.length
  }
  clear() {
    this.entries.length = 0
  }
  offer(cmd: string, context: string, time: number) {
    if (!cmd || cmd === 'view' || this.count >= 6) return false
    const first = this.entries[0]
    if (
      first &&
      (context !== first.context || !cmd.startsWith('keytap ') || !first.cmd.startsWith('keytap '))
    )
      return false
    this.entries.push({ cmd, context, time })
    return true
  }
  take(context: string, time: number) {
    const next = this.entries.shift()
    if (!next) return
    if (next.context !== context || time - next.time > 2800) {
      this.clear()
      return null
    }
    return next.cmd
  }
}

// The loupe is a second view of the same, already decoded frame, on this device.
// Keep it on the opposite side of the finger even in landscape or a small dialog.
export function pointerLens(scene: Rect, image: Rect, width: number, height: number, point: Point) {
  const { x, y } = point
  if (
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    x >= width ||
    y >= height ||
    !(image.width > 0 && image.height > 0 && scene.width >= 120 && scene.height >= 80)
  )
    return
  const px = image.x - scene.x + ((x + 0.5) * image.width) / width
  const py = image.y - scene.y + ((y + 0.5) * image.height) / height
  if (!(px >= 0 && py >= 0 && px < scene.width && py < scene.height)) return
  const wide = scene.width >= scene.height * 1.35
  const w = Math.min(264, Math.floor(wide ? scene.width * 0.42 : scene.width - 20))
  const h = Math.min(148, Math.floor(wide ? scene.height - 20 : scene.height * 0.41))
  const scale = Math.min(5, Math.max(2, (2 * image.width) / width))
  const left = wide ? (px < scene.width / 2 ? scene.width - w - 7 : 7) : (scene.width - w) / 2
  const top = wide ? (scene.height - h) / 2 : py < scene.height / 2 ? scene.height - h - 7 : 7
  return { px, py, w, h, top, left, scale, cx: scene.x + left + w / 2, cy: scene.y + top + h / 2 }
}
export function moveAim(p: Point, lens: { cx: number; cy: number; scale: number }, finger: Point) {
  return {
    x: p.x + Math.round((finger.x - lens.cx) / lens.scale),
    y: p.y + Math.round((finger.y - lens.cy) / lens.scale),
  }
}
export type AimTarget = { x: number; y: number; context: string }
export function aimCommand(target: AimTarget | undefined, context: string, menu: boolean) {
  if (!target || target.context !== context) return ''
  return pointerCommand(menu ? 'menu' : 'tap', target, undefined)
}
