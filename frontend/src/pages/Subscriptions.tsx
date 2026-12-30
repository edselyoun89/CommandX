import Cloud from './Cloud'
import Billing from './Billing'
import { useProfile, Loading, Failure } from '../ui'
export default function Subscriptions() {
  const p = useProfile()
  if (p.isLoading) return <Loading />
  if (!p.data) return <Failure retry={p.refetch} />
  return p.data.local_mode ? <Cloud mode="plans" /> : <Billing />
}
