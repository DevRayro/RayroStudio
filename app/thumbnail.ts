import * as T from 'three'
import { contentId, model, type Node } from './rbxm'
import { MESH } from '../shared/model'

export type Thumbnail = { eye: number[]; up: number[]; attachment: number[] }
function validFrame(raw: unknown): raw is number[] {
  if (!Array.isArray(raw) || raw.length !== 12 || !raw.every(Number.isFinite)) return false
  const axes = [3, 6, 9].map((i) => new T.Vector3(raw[i], raw[i + 1], raw[i + 2]))
  return (
    axes.every((a) => Math.abs(a.lengthSq() - 1) < 0.002) &&
    Math.abs(axes[0].cross(axes[1]).dot(axes[2]) - 1) < 0.002
  )
}
export function cameraOf(nodes: Node[]): Thumbnail | undefined {
  const part = (kind: string, name: string, parent?: Node) =>
    nodes.find(
      (x) => x.kind === kind && x.props.Name === name && (parent === undefined || x.parent === parent.id),
    )
  const accessory = nodes.find((x) => x.kind === 'Accessory')
  if (!accessory) return
  const config = part('Configuration', 'ThumbnailConfiguration', accessory)
  const handle = part('Part', 'Handle', accessory)
  if (!config || !handle) return
  const mesh = part('SpecialMesh', 'Mesh', handle)
  if (!mesh || contentId(mesh.props.MeshId || mesh.props.MeshContent) !== MESH) return
  const socket = part('Attachment', 'FaceCenterAttachment', handle)?.props.CFrame
  const view = part('CFrameValue', 'ThumbnailCameraValue', config)?.props.Value
  const target = part('ObjectValue', 'ThumbnailCameraTarget', config)?.props.Value
  if (target !== handle.id || !validFrame(view) || !validFrame(socket)) return
  const eye = view.slice(0, 3)
  const radius = Math.hypot(...eye)
  const up = [view[4], view[7], view[10]]
  if (
    radius < 1 ||
    radius > 180 ||
    Math.hypot(...socket.slice(0, 3)) > 4 ||
    new T.Vector3(...eye)
      .normalize()
      .cross(new T.Vector3(...up))
      .lengthSq() < 0.01
  )
    return
  return { eye, up, attachment: socket }
}
export async function inspectThumbnail(profile: string) {
  const r = await fetch('/api/accessory?id=template&p=' + encodeURIComponent(profile), {
    redirect: 'error',
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(6000),
  })
  if (!r.ok) return
  const bytes = await r.arrayBuffer()
  if (bytes.byteLength > 131072) return
  return cameraOf(model(bytes))
}

// A client-side estimate. The optical angle and diffuse lights were calibrated
// against the group's published 420px masks, not a configurable Roblox setting.
// Nothing in this preview writes back into the camera or the texture.
export function thumbnailCamera(camera: T.PerspectiveCamera, shot?: Thumbnail) {
  const position = shot?.eye || [0, 0, 20]
  const up = shot?.up || [0, 1, 0]
  camera.position.set(position[0], position[1], position[2])
  camera.up.set(up[0], up[1], up[2])
  camera.lookAt(0, 0, 0)
  camera.fov = 3.99
  camera.near = 0.001
  camera.far = 240
  camera.aspect = 1
  camera.updateProjectionMatrix()
}
export function thumbnailLights() {
  const group = new T.Group()
  const main = new T.DirectionalLight(new T.Color(1.072, 1.116, 1.138), Math.PI)
  main.position.set(0.342, 0.921, 0.53)
  const fill = new T.DirectionalLight(new T.Color(0.387, 0.389, 0.395), Math.PI)
  fill.position.set(-0.134, -0.333, -0.145)
  group.add(new T.AmbientLight(new T.Color(0.193, 0.181, 0.163), Math.PI), main, fill)
  return group
}
