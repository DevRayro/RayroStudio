export type Listing = {
  id: string
  name: string
  description: string
  group: string
  image: string
  created: string
  approved: boolean
  status: string
  published: boolean
  scheduled: boolean
  onSale: boolean
  canRelease: boolean
}
export type Estimate = { listing: Listing; fee: number; floor: number }
export type Order = {
  id: string
  group: string
  name: string
  description: string
  payer: string
  username: string
  price: number
  fee: number
  floor: number
  start: number | null
  regional: boolean
  expires: number
  ticket: string
}
export type Receipt = {
  order: Order
  state: 'sending' | 'accepted' | 'pending' | 'unknown' | 'refused'
  at: number
}
