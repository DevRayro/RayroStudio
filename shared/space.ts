export const mediaTypes = ['image', 'mesh', 'audio', 'backdrop'] as const
export type MediaType = (typeof mediaTypes)[number]
export const mediaLabels: Record<MediaType, string> = {
  image: 'Images',
  mesh: 'Modèles 3D',
  audio: 'Pistes audio',
  backdrop: 'Fonds vidéo',
}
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
