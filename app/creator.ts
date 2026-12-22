import { isId } from '../shared/model'

const base = 'https://create.roblox.com/dashboard/creations/'
export const avatarHub = base + 'avatar-items?activeTab=AvatarItems&filterIndex=0'

export function manageAvatar(id?: string) {
  return isId(id) ? base + 'catalog/' + id + '/configure' : avatarHub
}
export function avatarInsights(id: string, days = 7) {
  return isId(id)
    ? base + 'catalog/' + id + '/analytics?rangeType=' + (days === 90 ? 'Last90Days' : 'Last7Days')
    : avatarHub
}
