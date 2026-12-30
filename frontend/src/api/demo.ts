import { useQuery } from '@tanstack/react-query'
import api from './client'
import { tr as t } from '../locale'

export type Size = { cpu: number; ram: number; disk: number; price: number; cost: number }
export type Rental = {
  id: number
  name: string
  status: 'running' | 'stopped' | 'expired'
  image: string
  region: string
  expires: string
  size: string
}
export type Account = {
  version: number
  balance: number
  plan: string
  until: string | null
  plans: Record<string, { limit: number; price: number; discount: number }>
  sizes: Record<string, Size>
  images: string[]
  regions: string[]
  servers: Rental[]
  focus?: number
  entries: {
    id: number
    action: string
    target: string
    delta: number
    balance: number
    created_at: string
  }[]
}
export const cities: Record<string, string> = {
  msk: t('Москва', 'Moscow'),
  spb: t('Санкт-Петербург', 'Saint Petersburg'),
  ams: t('Амстердам', 'Amsterdam'),
}
export const states = {
  running: t('Работает', 'Running'),
  stopped: t('Остановлен', 'Stopped'),
  expired: t('Срок истёк', 'Expired'),
}
export const spec = (s: Size) => s.cpu + ' vCPU · ' + s.ram + ' GB RAM · ' + s.disk + ' GB SSD'

export const demoKey = ['demo'] as const
export function useDemo(enabled: boolean, live = false) {
  return useQuery({
    queryKey: demoKey,
    queryFn: async ({ signal }) => (await api.get<Account>('/demo/', { signal })).data,
    enabled,
    staleTime: 15000,
    refetchInterval: live ? 60000 : false,
  })
}
