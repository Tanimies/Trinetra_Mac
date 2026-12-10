import { Radio } from 'lucide-react'
import type { ActiveAttack } from './attackLabTypes'

const metres = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1)} km` : `${Math.round(value)} m`)

/** The mission screen's notice while a simulated attack is on: which aircraft, what kind, how long is left. Nothing is shown when no attack is active. */
export function ActiveAttackBanner({ attacks }: { attacks: ActiveAttack[] }) {
  if (attacks.length === 0) return null
  return <section className="panel mc-attack" aria-label="Attack in progress" data-mc-panel="attack">
    <b className="mc-attack-title" role="status"><Radio size={15} aria-hidden="true"/> SIMULATED GPS ATTACK IN PROGRESS · {attacks.map(item => item.aircraft_id).join(', ')}</b>
    <ul>{attacks.map(item => <li key={item.aircraft_id}><b>{item.aircraft_id}</b> · {item.label} · <span>{Math.max(0, item.remaining_s)} s left</span> · reported position {metres(item.offset_m)} from the true one</li>)}</ul>
    <small>Only the monitor's copy of the GPS data is changed. The simulated aircraft flies on its true position.</small>
  </section>
}
