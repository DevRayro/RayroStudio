import type { Sale } from '../shared/model'
import { decodeSalesView, type SalesResult } from '../shared/salesView'

type Read = <T>(path: string) => Promise<T>
const changed = 'Les ventes ont changé pendant le chargement. Relance la lecture.'
const invalid = 'La liste de ventes reçue est incomplète. Relance la lecture.'
async function readPages(read: Read) {
  const all: Sale[] = []
  const seen = new Set<string>()
  let cursor = ''
  for (;;) {
    const batch = await read<Sale[]>('sales' + cursor)
    if (!Array.isArray(batch) || batch.length > 2000) throw Error(invalid)
    for (const row of batch) {
      if (seen.has(row.id)) throw Error(changed)
      seen.add(row.id)
      all.push(row)
    }
    if (batch.length < 2000) return all
    const end = batch[batch.length - 1]
    cursor = '?before=' + end.at + '&after=' + encodeURIComponent(end.id)
  }
}
type SalesUpdate = { rows?: Sale[]; version?: number }
export async function readDashboard(read: Read, known?: number): Promise<SalesUpdate> {
  const view = (version?: number) =>
    read<SalesResult>('sales/view' + (version === undefined ? '' : '?version=' + version))
  let result: SalesResult
  try {
    result = await view(known)
  } catch (e) {
    // An open dashboard can outlive a rollback to the paginated server.
    if ((e as { status?: number })?.status === 404) return { rows: await readPages(read) }
    throw e
  }
  if (result.format === 'unchanged' && known !== undefined && result.version === known)
    return { version: known }
  // The page route remains available for accounts that exceed the snapshot
  // limit. Never show a mix of two revisions, even after a concurrent import.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (result.format === 1) return { rows: decodeSalesView(result), version: result.version }
    if (result.format !== 'pages' || !Number.isSafeInteger(result.version)) throw Error(invalid)
    const current = result.version
    const rows = await readPages(read)
    result = await view(current)
    if (result.format === 'unchanged' && result.version === current) return { rows, version: current }
    if (result.version === current) throw Error(invalid)
  }
  if (result.format === 1) return { rows: decodeSalesView(result), version: result.version }
  throw Error(changed)
}
