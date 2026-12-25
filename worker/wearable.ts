import type { Node } from '../app/rbxm'
import type { Profile } from '../shared/model'
import { check, cloud, Fault, latest, numeric, remote } from './roblox'
import { taskStatus } from './pipeline'
import read from './wearable.luau'

type Place = Pick<Profile, 'place' | 'universe'>
export function inspectionScript(place: Place, version: string, id: string, kind: number) {
  const clothing: Record<number, string> = { 2: 'ShirtGraphic', 11: 'Shirt', 12: 'Pants', 18: 'Decal' }
  const expected = clothing[kind] || 'Accessory'
  return (
    'assert(game.PlaceId==' +
    numeric(place.place) +
    ' and game.GameId==' +
    numeric(place.universe) +
    ' and game.PlaceVersion==' +
    numeric(version) +
    ',"VERSION_MISMATCH")\nlocal itemId=' +
    numeric(id) +
    '\nlocal expected="' +
    expected +
    '"\n' +
    read
  )
}

export async function inspectWearable(place: Place, key: string, id: string, kind: number): Promise<Node[]> {
  const version = await latest(place, key)
  const root =
    'universes/' +
    numeric(place.universe) +
    '/places/' +
    numeric(place.place) +
    '/versions/' +
    numeric(version)
  const script = inspectionScript(place, version, id, kind)
  const data = await remote(
    cloud + 'cloud/v2/' + root + '/luau-execution-session-tasks',
    {
      method: 'POST',
      headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ script, timeout: '20s' }),
    },
    'Roblox fitting room',
  )
  const task = data.path
  check(
    typeof task === 'string' &&
      task.startsWith('universes/' + place.universe + '/places/' + place.place + '/') &&
      /^[\w\/-]+$/.test(task),
    'Unknown Roblox session.',
  )
  for (let i = 0; i < 15; i++) {
    await new Promise((resolve) => setTimeout(resolve, i < 3 ? 850 : 1600))
    const result = await taskStatus({ task }, key)
    if (!result) continue
    check(result.issue !== 'incompatible', 'Roblox could not fit this item to a classic R6 body.', 422)
    const nodes = result.nodes
    check(
      Array.isArray(nodes) && nodes.length >= 1 && nodes.length <= 12 && JSON.stringify(nodes).length < 12000,
      'Roblox did not share this item with the fitting room.',
      403,
    )
    return nodes
  }
  throw new Fault('The Roblox fitting room took too long. Try again shortly.', 504)
}
