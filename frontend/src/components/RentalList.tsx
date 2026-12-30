import { Link } from 'react-router-dom'
import { HardDrive, ArrowRight } from 'lucide-react'
import { type Account, type Rental, cities, states, spec } from '../api/demo'
import { tr } from '../locale'
import { date } from '../ui'
import '../pages/Cloud.css'
export function Indicator({ item }: { item: Rental }) {
  return (
    <span
      className={'state ' + (item.status === 'running' ? 'good' : item.status === 'expired' ? 'bad' : '')}
    >
      {states[item.status]}
    </span>
  )
}

export default function RentalList({ d }: { d: Account }) {
  return (
    <div className="ledger">
      {d.servers.map((item) => (
        <Link className="rental-row row wrap" key={item.id} to={'/cloud/' + item.id}>
          <HardDrive />
          <div>
            <strong>{item.name}</strong>
            <small>
              {item.image} · {cities[item.region]} · {spec(d.sizes[item.size])}
            </small>
          </div>
          <Indicator item={item} />
          <small>
            {item.status === 'expired' ? tr('Истёк', 'Expired') : tr('До', 'Until')} {date(item.expires)}
          </small>
          <ArrowRight />
        </Link>
      ))}
    </div>
  )
}
