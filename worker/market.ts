import { matchingName } from './queue'
import type { Listing, Order, Estimate } from '../shared/market'
import { isId, type Product } from '../shared/model'
import { remote, check, numeric, limited, images, Fault } from './roblox'

const base = 'https://itemconfiguration.roblox.com/v1/'
const headers = (key: string) => ({ 'x-api-key': key })
const read = (route: string, key: string) => remote(base + route, { headers: headers(key) }, 'Marketplace')
const amount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const states = ['Needs review', 'In moderation', 'Rejected', 'Approved', 'Action required']

// Parse only FaceAccessories for the authenticated group. There is no fallback
// from missing ownership or moderation fields to a public catalog result.
export function parseListing(raw: any, group: string): Listing {
  const owner = raw?.creator?.Group ?? raw?.creator?.group
  const groupId = String(owner?.GroupId ?? owner?.groupId)
  const type = raw?.marketplaceItemDetails?.assetDetails?.assetType
  check(
    groupId === group && type === 42 && isId(String(raw.id)),
    'You need a face accessory from this group.',
  )
  const moderation = raw.moderationStatus
  const approved = moderation === 3 && !raw.isUpdating
  const published =
    !!raw.isCollectible || !!raw.collectibleDetails?.collectibleItemId || !!raw.collectibleItemType
  const onSale = raw.saleStatus === 0 || raw.saleStatus === 2
  const scheduled = !!(raw.scheduledRelease?.OnSaleTime || raw.scheduledRelease?.onSaleTime)
  const delisted = (raw.delistingStatus?.Status ?? raw.delistingStatus?.status) === 1
  const canRelease =
    approved &&
    !published &&
    raw.isCollectible === false &&
    raw.saleStatus === 1 &&
    !scheduled &&
    !delisted &&
    [0, 1].includes(raw.cannotBePublishedReason)
  return {
    id: String(raw.id),
    group,
    name: limited(raw.name, 200, 1),
    description: limited(raw.description || '', 2048),
    image: '',
    created: String(raw.createdTime || ''),
    approved,
    status: raw.isUpdating
      ? 'Updating'
      : delisted
        ? 'Removed'
        : !approved
          ? states[moderation] || states[0]
          : onSale
            ? 'On sale'
            : scheduled
              ? 'Scheduled'
              : published
                ? 'Off sale'
                : canRelease
                  ? 'Ready to publish'
                  : 'Needs review',
    published,
    scheduled,
    onSale,
    canRelease,
  }
}
export async function checkMarketplace(group: string, key: string) {
  // A read probe cannot prove Roblox will accept the later paid request.
  const result = await read('items/by-creator?assetType=42&groupId=' + numeric(group) + '&limit=10', key)
  check(Array.isArray(result.items), 'Could not verify access to this group.')
}
export async function previewFee(key: string) {
  const x = await read(
    'collectibles/publishing-fees/preview?AssetType=42&Quantity=0&PublishingType=2&IsFree=false',
    key,
  )
  check(amount(x?.publishingFeeInRobux) && x.publishingFeeType === 2, 'The publishing fee is unavailable.')
  return x.publishingFeeInRobux as number
}
export async function listCreator(group: string, key: string) {
  const res = await read('items/by-creator?assetType=42&groupId=' + numeric(group) + '&limit=30', key)
  check(Array.isArray(res.items), 'Could not read the list of items.')
  const out: Listing[] = []
  for (const item of res.items) {
    try {
      out.push(parseListing(item, group))
    } catch {
      /* Ignore unrecognized metadata. */
    }
  }
  if (out.length) {
    const thumbs = await images(out.map((x) => x.id)).catch(() => ({}) as Record<string, string>)
    for (const entry of out) entry.image = thumbs[entry.id] || ''
  }
  return out
}
export async function readListing(group: string, id: string, key: string) {
  const raw = await read('items?itemType=0&itemId=' + numeric(id), key)
  const item = parseListing(raw.item, group)
  check(item.id === id, 'The listing returned by Roblox is different.')
  return item
}
export function asProduct(item: Listing): Product {
  return {
    id: item.id,
    name: item.name,
    image: item.image,
    kind: 42,
    group: item.group,
    created: item.created,
    price: null,
    onSale: item.onSale,
  }
}
export async function estimate(group: string, id: string, key: string): Promise<Estimate> {
  const listing = await readListing(group, id, key)
  check(
    listing.canRelease,
    'Publication not available for « ' + listing.name + ' » · ' + listing.status + '. Check Creator Hub.',
  )
  const [fees, prices, thumbs] = await Promise.all([
    read(
      'collectibles/publishing-fees?TargetType=0&TargetID=' +
        listing.id +
        '&Quantity=0&SaleLocation=1&ResaleRestriction=2&IsFree=false&PublishingType=2',
      key,
    ),
    read('collectibles/price-floor?TargetType=0&TargetId=' + listing.id + '&PublishingType=2', key),
    images([listing.id]).catch(() => ({}) as Record<string, string>),
  ])
  const fee = fees.publishingFeeInRobux,
    floor = prices.priceFloorInRobux
  check(
    amount(fee) && amount(floor) && floor > 0 && fees.publishingFeeType === 2,
    'Roblox did not confirm the price floor and total fee.',
  )
  listing.image = thumbs[listing.id] || ''
  return { listing, fee, floor }
}
export function validateStart(start: unknown) {
  if (start === null) return null
  check(
    typeof start === 'number' &&
      Number.isSafeInteger(start) &&
      start > Date.now() + 60000 &&
      start < Date.now() + 30 * 86400000,
    'Choose a date between a minute and 30 days.',
  )
  return start
}
export async function quote(group: string, input: any, key: string): Promise<Order> {
  const payer = numeric(input.payer),
    price = input.price,
    start = validateStart(input.start)
  check(
    typeof input.regional === 'boolean' && amount(price) && price > 0,
    'Specify the price and regional pricing.',
  )
  const [{ listing, fee, floor }, account] = await Promise.all([
    estimate(group, numeric(input.id), key),
    remote('https://users.roblox.com/v1/users/' + payer, {}, 'Publication account'),
  ])
  check(
    String(account.id) === payer && !!account.name && account.isBanned === false,
    'Could not verify the Roblox account.',
  )
  check(floor <= price, 'The price is under the Roblox floor of ' + floor + ' Robux.')
  return {
    id: listing.id,
    group,
    payer,
    username: limited(account.name, 60, 1),
    price,
    fee,
    floor,
    start,
    regional: input.regional,
    name: limited(input.name, 50, 1),
    description: limited(input.description || '', 1000),
    expires: Date.now() + 3 * 60000,
    ticket: crypto.randomUUID(),
  }
}
export async function fresh(order: Order, key: string, verified?: Listing) {
  check(order.expires > Date.now(), 'Quote expired. Check the fees again.', 409)
  validateStart(order.start)
  const { listing, fee, floor } = await estimate(order.group, order.id, key)
  if (verified)
    check(
      verified.id === listing.id &&
        verified.created === listing.created &&
        matchingName(verified.name, listing.name),
      'The verified listing changed. Review it in Creator Hub.',
      409,
    )
  check(fee === order.fee && floor === order.floor, 'Roblox pricing changed. Check the fees again.', 409)
}
export async function submitOrder(order: Order, key: string) {
  // Identical requests share an idempotency token. Never retry a paid POST automatically.
  const body = {
    idempotencyToken: order.ticket,
    targetId: Number(order.id),
    targetType: 0,
    publishingType: 2,
    agreedPublishingFee: order.fee,
    creatorGroupId: Number(order.group),
    publisherUserId: Number(order.payer),
    resaleRestriction: 2,
    priceInRobux: order.price,
    priceOffset: 0,
    optOutFromRegionalPricing: !order.regional,
    isFree: false,
    saleLocationConfiguration: { saleLocationType: 1, places: [] },
    name: order.name,
    description: order.description,
    onSaleTime: order.start === null ? undefined : new Date(order.start).toISOString(),
  }
  let response: Response
  try {
    response = await fetch(base + 'collectibles', {
      method: 'POST',
      redirect: 'manual',
      headers: { ...headers(key), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new Fault('Roblox did not confirm the request. Check the Creator Hub before any other action.', 502)
  }
  if ([400, 401, 402, 403, 404, 412].includes(response.status)) return 'refused' as const
  if (!response.ok) return 'unknown' as const
  const data = (await response.json().catch(() => ({}))) as { status?: number }
  return data.status === 0
    ? ('accepted' as const)
    : data.status === 2
      ? ('pending' as const)
      : data.status === 1
        ? ('refused' as const)
        : ('unknown' as const)
}
