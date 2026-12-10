import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, LocateFixed } from 'lucide-react'
import type { Px4TelemetryVehicle } from '../types'
import type { AircraftRow } from './missionControlModel'

// ---------------------------------------------------------------------------------------------------- follow
/** What the person chose in the Follow list: an aircraft id, the aircraft selected on the page, or nothing. */
export type FollowTarget = string

export type FollowOption = { id: string; role: string | null; reason: string | null }

/** Why an aircraft cannot be followed right now (null: it can). The aircraft is listed either way. */
export function followReason(vehicle: Px4TelemetryVehicle | null | undefined): string | null {
  if (!vehicle) return 'no position yet'
  if (vehicle.status !== 'connected') return 'link lost'
  const position = vehicle.position
  if (!position || position.valid !== true || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return 'no position yet'
  return null
}

export function followOptions(rows: AircraftRow[]): FollowOption[] {
  return rows.map(row => ({ id: row.id, role: row.plan?.role ?? null, reason: followReason(row.vehicle) }))
}

export function FollowControl({ options, target, following, effectiveId, note, onTarget, onToggle }: {
  options: FollowOption[]; target: FollowTarget; following: boolean; effectiveId: string | null; note: string
  onTarget: (next: FollowTarget) => void; onToggle: () => void
}) {
  const label = following && effectiveId ? `FOLLOW ${effectiveId}` : 'FOLLOW OFF'
  return <span className={`mc-follow ${following ? 'on' : 'off'}`}>
    <button type="button" className="mc-follow-toggle" aria-pressed={following} aria-label={following && effectiveId ? `Following ${effectiveId}. Press to stop.` : 'Follow is off. Press to follow.'} disabled={options.length === 0} onClick={onToggle}>
      <LocateFixed size={13}/> {label}</button>
    <select className="mc-follow-select" aria-label="Follow target" value={target} onChange={event => onTarget(event.target.value)} disabled={options.length === 0}>
      <option value="selected">Selected aircraft</option>
      {options.map(item => <option key={item.id} value={item.id} disabled={item.reason !== null}>{item.id}{item.role ? ` · ${item.role}` : ''}{item.reason ? ` (${item.reason})` : ''}</option>)}
      <option value="none">None</option>
    </select>
    {note && <span className="mc-follow-note" role="status">{note}</span>}
  </span>
}

// ---------------------------------------------------------------------------------------------------- threat beacon
export type BeaconLevel = 'clear' | 'watch' | 'suspected' | 'confirmed' | 'critical'
export type ThreatBeaconState = { level: BeaconLevel; aircraftId: string | null; detail: string; since: number | null; acknowledged: boolean }
export const NO_BEACON: ThreatBeaconState = { level: 'clear', aircraftId: null, detail: '', since: null, acknowledged: false }
const RANK: Record<BeaconLevel, number> = { clear: 0, watch: 1, suspected: 2, confirmed: 3, critical: 4 }
const NAME: Record<BeaconLevel, string> = { clear: 'Clear', watch: 'Watch', suspected: 'Suspected', confirmed: 'Confirmed', critical: 'Critical' }

/** How the beacon looks for a threat state: hidden, steady amber (Watch), flashing red (Suspected, Confirmed, critical states such as a lost link), or steady red once acknowledged. */
export function beaconLook(state: ThreatBeaconState): 'hidden' | 'watch' | 'flash' | 'steady-red' {
  if (state.level === 'clear') return 'hidden'
  if (state.level === 'watch') return 'watch'
  return state.acknowledged ? 'steady-red' : 'flash'
}

const duration = (since: number | null, now: number) => {
  if (since === null) return 'just now'
  const seconds = Math.max(0, Math.round((now - since) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export function ThreatBeacon({ state, onActivate }: { state: ThreatBeaconState; onActivate: (aircraftId: string | null) => void }) {
  const look = beaconLook(state)
  const [now, setNow] = useState(() => Date.now())
  const [announcement, setAnnouncement] = useState('')
  const previous = useRef(0)
  useEffect(() => {
    if (look === 'hidden') return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [look])
  // Said once per rise of the level, never repeated while it stays or falls.
  useEffect(() => {
    const rank = RANK[state.level]
    if (rank > previous.current && rank > 0) setAnnouncement(`GPS threat ${NAME[state.level].toLowerCase()}${state.aircraftId ? ` on ${state.aircraftId}` : ''}.`)
    if (rank === 0) setAnnouncement('')
    previous.current = rank
  }, [state.level, state.aircraftId])
  if (look === 'hidden') return <span className="mc-beacon-slot"><span className="sr-only" role="status" aria-live="polite">{announcement}</span></span>
  const text = `${NAME[state.level].toUpperCase()}${state.aircraftId ? ` · ${state.aircraftId}` : ''}`
  const tip = `${NAME[state.level]}${state.aircraftId ? ` · ${state.aircraftId}` : ''}${state.detail ? ` · ${state.detail}` : ''} · active ${duration(state.since, now)}${state.acknowledged ? ' · acknowledged' : ''}`
  return <span className="mc-beacon-slot">
    <button type="button" className={`mc-beacon ${look}`} aria-label={`GPS threat ${tip}. Select the affected aircraft, follow it and show the threat section.`} aria-describedby="mc-beacon-tip"
      onClick={() => onActivate(state.aircraftId)}>
      <AlertTriangle size={16} aria-hidden="true"/><span className="mc-beacon-text">{text}</span></button>
    <span id="mc-beacon-tip" role="tooltip" className="mc-beacon-tip">{tip}</span>
    <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
  </span>
}
