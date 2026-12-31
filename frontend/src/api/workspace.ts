import { useQuery } from '@tanstack/react-query'
import api from './client'
import type { MetricData } from './servers'

export type Notice = {
  id: string
  kind: string
  title: string
  when: string
  path: string
  severity: 'warn' | 'info'
  seen: boolean
}
export type Snapshot = {
  assistant: boolean
  events: Notice[]
  samples: Record<number, MetricData>
  locked: number[]
}
export const useWorkspace = () =>
  useQuery({
    queryKey: ['workspace'],
    queryFn: async ({ signal }) => (await api.get<Snapshot>('/workspace/', { signal })).data,
    staleTime: 15000,
    refetchInterval: 60000,
    retry: 1,
  })
export async function markSeen(ids: string[]) {
  return (await api.post<Snapshot>('/workspace/', { ids })).data
}
