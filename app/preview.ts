import * as T from 'three'
import { masked, disposeTree } from './mesh'
import { clip } from './film'
import { cframe } from './skeleton'
import type { Thumbnail } from './thumbnail'

export type Mode = 'model' | 'wear' | 'icon'
export type Body = 'classic' | 'woman' | 'girl'
export async function buildPreview(
  src: string,
  model: ArrayBuffer | undefined,
  mode: Mode,
  body: Body,
  shot?: Thumbnail,
) {
  const mesh = await masked(src, model)
  const root = new T.Group()
  root.add(mesh)
  try {
    let head = 0,
      center = 0,
      span = 1
    if (mode === 'wear') {
      const c = clip()
      c.torso = body
      // Retain the real R6 head under the accessory. A transparent area or a
      // mesh that is too small must reveal the head rather than empty space.
      const { avatar } = await import('./r6')
      const actor = await avatar(c)
      root.add(actor.root)
      const socket = actor.anchors.get('FaceCenterAttachment')
      if (!socket) throw Error('L’attache du visage est absente.')
      const offset = shot ? cframe(shot.attachment).invert() : new T.Matrix4().makeRotationY(Math.PI)
      mesh.applyMatrix4(offset)
      socket.add(mesh)
      actor.pose(0, 0, c)
      head = socket.getWorldPosition(new T.Vector3()).y
      center = head / 2 + 0.3
    } else if (mode === 'icon') {
      const previous = mesh.material
      // The material owns the texture until the preview is disposed.
      const copy: T.Mesh = new T.Mesh(
        mesh.geometry,
        new T.MeshLambertMaterial({
          map: previous.map,
          alphaTest: previous.alphaTest,
          side: previous.side,
        }),
      )
      root.remove(mesh)
      root.add(copy)
      previous.dispose()
    } else {
      mesh.geometry.computeBoundingBox()
      const box = mesh.geometry.boundingBox!
      span = Math.max(...box.getSize(new T.Vector3()).toArray())
      if (!Number.isFinite(span) || span <= 0) throw Error('Dimensions de maillage invalides.')
      mesh.position.copy(box.getCenter(new T.Vector3())).negate()
    }
    return { root, head, center, span, mode, shot }
  } catch (e) {
    disposeTree(root)
    throw e
  }
}

export type Orbit = { x: number; y: number; zoom: number }
export const newOrbit = (): Orbit => ({ x: 0, y: 0, zoom: 1 })
export const zoomBy = (value: number) => Math.max(0.55, Math.min(3.2, value))
export function spin(orbit: Orbit, dx: number, dy: number) {
  orbit.x = (orbit.x + dx) % (2 * Math.PI)
  orbit.y = Math.max(-1.48, Math.min(1.48, orbit.y + dy))
}
type Finger = { clientX: number; clientY: number; pointerId: number }
const distance = (a: Finger, b: Finger) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
export class OrbitGesture {
  private contacts = new Map<number, Finger>()
  clear() {
    this.contacts.clear()
  }
  begin(point: Finger) {
    if (this.contacts.size < 2) this.contacts.set(point.pointerId, point)
  }
  end(id: number) {
    this.contacts.delete(id)
  }
  move(orbit: Orbit, point: Finger) {
    const from = this.contacts.get(point.pointerId)
    if (!from) return false
    this.contacts.set(point.pointerId, point)
    if (this.contacts.size === 1) {
      spin(orbit, (point.clientX - from.clientX) * 0.011, (point.clientY - from.clientY) * 0.011)
      return true
    }
    const other = [...this.contacts.values()].find((x) => x.pointerId !== point.pointerId)!
    const initial = distance(from, other),
      next = distance(point, other)
    if (initial > 5 && next > 5) orbit.zoom = zoomBy((orbit.zoom * next) / initial)
    return true
  }
}
