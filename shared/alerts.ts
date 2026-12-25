export type AlertKind =
  | 'ready'
  | 'archived'
  | 'onSale'
  | 'saleError'
  | 'error'
  | 'video'
  | 'videoError'
  | 'desktop'
  | 'desktopError'
export type Alerts = { masks: boolean; movies: boolean; desktop: boolean }
export type AlertSettings = {
  publicKey: string
  fingerprint: string
  active: number
  until: number
} & Alerts
export type AlertDestination = { group: string; kind: AlertKind }
export function alertLink(hash: string): AlertDestination | undefined {
  const match =
    /^#alert=(ready|archived|onSale|saleError|error|video|videoError|desktop|desktopError)\.([1-9][0-9]{0,15})$/.exec(
      hash,
    )
  if (match) return { group: match[2], kind: match[1] as AlertKind }
}
export function videoNotice(kind: AlertKind) {
  return kind === 'video' || kind === 'videoError'
}
export function desktopNotice(kind: AlertKind) {
  return kind === 'desktop' || kind === 'desktopError'
}
