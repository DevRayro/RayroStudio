import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { cameraOf, thumbnailCamera } from '../app/thumbnail'
import { newOrbit, OrbitGesture, spin } from '../app/preview'
import { MESH } from '../shared/model'
import type { Node } from '../app/rbxm'
vi.mock('../app/state', () => ({ fileUrl: (s: string) => s }))

const frame = [0, 0, 18, 1, 0, 0, 0, 1, 0, 0, 0, 1]
const anchor = [0, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, -1]
function fixture(): Node[] {
  return [
    { id: 1, parent: -1, kind: 'Accessory', props: { Name: 'template' } },
    { id: 2, parent: 1, kind: 'Configuration', props: { Name: 'ThumbnailConfiguration' } },
    { id: 3, parent: 2, kind: 'CFrameValue', props: { Name: 'ThumbnailCameraValue', Value: [...frame] } },
    { id: 4, parent: 2, kind: 'ObjectValue', props: { Name: 'ThumbnailCameraTarget', Value: 5 } },
    { id: 5, parent: 1, kind: 'Part', props: { Name: 'Handle' } },
    { id: 6, parent: 5, kind: 'Attachment', props: { Name: 'FaceCenterAttachment', CFrame: [...anchor] } },
    { id: 7, parent: 5, kind: 'SpecialMesh', props: { Name: 'Mesh', MeshContent: 'rbxassetid://' + MESH } },
  ]
}
it('uses the verified target and attachment and points the thumbnail camera at the center', () => {
  const shot = cameraOf(fixture())
  expect(shot).toEqual({ eye: [0, 0, 18], up: [0, 1, 0], attachment: anchor })
  const camera = new T.PerspectiveCamera(42, 1.5, 20, 20.8)
  thumbnailCamera(camera, shot)
  camera.updateMatrixWorld()
  const front = new T.Vector3(0, 0, 0).project(camera)
  expect(camera.aspect).toBe(1)
  expect(front.x).toBeCloseTo(0)
  expect(front.y).toBeCloseTo(0)
  expect(front.z).toBeLessThan(1)
  const edge = new T.Vector3(0.6, 0, 0.2).project(camera)
  expect(edge.x).toBeGreaterThan(0.94)
  expect(edge.x).toBeLessThan(1)
  thumbnailCamera(camera)
  expect(camera.position.z).toBe(20)
})
it('avoids attributing a default framing or invalid model to the verified Roblox camera', () => {
  for (const mutate of [
    (x: Node[]) => (x[3].props.Value = 6),
    (x: Node[]) => (x[6].props.MeshContent = 'rbxassetid://12345'),
    (x: Node[]) => (x[4].parent = 2),
    (x: Node[]) => (x[5].props.CFrame = [1, 2, 3]),
    (x: Node[]) => (x[5].props.CFrame = [0, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, 1]),
    (x: Node[]) => (x[5].props.CFrame = [0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0]),
    (x: Node[]) => (x[2].props.Value = [NaN, ...frame.slice(1)]),
    (x: Node[]) => (x[2].props.Value = [0, 20, 0, ...frame.slice(3)]),
    (x: Node[]) => (x[2].props.Value = [0, 0, 0, ...frame.slice(3)]),
    (x: Node[]) => (x[2].props.Value = [0, 0, 888, ...frame.slice(3)]),
    (x: Node[]) => (x[2].parent = 1),
    (x: Node[]) => (x[2].kind = 'Script'),
  ]) {
    const nodes = fixture()
    mutate(nodes)
    expect(cameraOf(nodes)).toBeUndefined()
  }
})
it('pinching a mask changes distance without changing either angle', () => {
  const gesture = new OrbitGesture()
  const pose = newOrbit()
  const point = (pointerId: number, clientX: number, clientY = 30) => ({ pointerId, clientX, clientY })
  gesture.begin(point(1, 10))
  gesture.begin(point(2, 90))
  gesture.move(pose, point(1, -10))
  gesture.move(pose, point(2, 150))
  expect(pose).toEqual({ x: 0, y: 0, zoom: 2 })
  gesture.move(pose, point(2, 500))
  expect(pose.zoom).toBe(3.2)
  gesture.move(pose, point(2, 0))
  expect(pose.zoom).toBe(0.55)
  gesture.end(2)
  gesture.move(pose, point(1, 0, 50))
  expect(pose.x).toBeCloseTo(0.11)
  expect(pose.y).toBeCloseTo(0.22)
  gesture.clear()
  expect(gesture.move(pose, point(1, 1, 1))).toBe(false)
  spin(pose, 2 * Math.PI, 120)
  expect(pose.x).toBeCloseTo(0.11)
  expect(pose.y).toBe(1.48)
})
