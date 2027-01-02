export const mediaTypes = ['image', 'mesh', 'audio', 'backdrop', 'rigid', 'surface', 'wrap'] as const
export type MediaType = (typeof mediaTypes)[number]
export const mediaLabels: Record<MediaType, string> = {
  image: 'Images',
  mesh: '3D models',
  audio: 'Audio tracks',
  backdrop: 'Video Fund',
  rigid: 'R6 accessories',
  surface: 'Accessory textures',
  wrap: 'Clothing cages',
}
// Rigid accessories and older tools are kept at their native scale and full detail.
export const maxRigidTriangles = 60_000
export const maxSurfaceSize = 2048
// Match the per-input limit of the offline renderer in remote/movie_io.py.
export const maxSurfaceBytes = 12_000_000
export const fileGrace = 7 * 86400000
export const releaseLimit = 50
export type FileInfo = { id: string; kind: MediaType; bytes: number; added: number; touched: number }
export type SpaceInfo = {
  database: number
  files: number
  media: number
  renders: number
  library: number
  group: {
    types: Record<MediaType, { count: number; bytes: number }>
    saved: number
    reuses: number
    pending: number
    waitingUntil: number
    unlinked: FileInfo[]
  }
}
