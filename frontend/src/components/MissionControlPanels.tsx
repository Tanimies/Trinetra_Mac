import { useState, type ReactNode } from 'react'
import { AlertTriangle, Battery, BatteryWarning, Box, CheckCircle2, Layers, Maximize2 } from 'lucide-react'
import type { MissionDeployment } from '../services/auth'
import type { GazeboPoseSnapshot } from '../types'
import type { MapLayers, Basemap } from './CesiumLiveMap'
import { ROLE_COLORS, THRESHOLDS, batteryTone, deploymentVersionLabel, isLegacyDeployment, routeSummary, type Alert, type AircraftRow, type LogEntry } from './missionControlModel'

const NO_DATA = 'no data'
const num = (value: number | null | undefined, digits = 1, suffix = '') =>
  typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(digits)}${suffix}` : NO_DATA

export type ChipState = 'ok' | 'warn' | 'bad' | 'unknown'
export interface StatusChip { key: string; label: string; state: ChipState; detail: string }

export function ConnectionChips({ chips }: { chips: StatusChip[] }) {
  return <ul className="mc-chips" aria-label="Connection status">{chips.map(chip =>
    <li key={chip.key} className={`mc-chip ${chip.state}`} title={chip.detail}><i aria-hidden="true"/><span>{chip.label}</span><b>{chip.detail}</b></li>)}</ul>
}

export function LoadProgress({ seconds, error, onRetry }: { seconds: number; error: string; onRetry: () => void }) {
  const slow = seconds >= 6
  const stuck = seconds >= 15
  return <div className={`mc-load-progress ${stuck || error ? 'stuck' : ''}`} role="status" aria-live="polite">
    <ol>
      <li className="done">The page opened and signed in.</li>
      <li className={error ? 'failed' : 'running'}>{error ? `The backend answered with an error: ${error}` : `Asking the backend for the latest deployment${seconds > 0 ? ` (${seconds} s)` : ''}…`}</li>
      <li className="pending">Then reading the aircraft, the map layers and the threat monitor.</li>
    </ol>
    {!error && slow && <small>{stuck ? 'The backend has not answered for 15 s: it may be busy (a simulation start loads the computer) or not running.' : 'Slower than usual: the computer is probably busy.'}</small>}
    {(error || stuck) && <button type="button" className="button-secondary" onClick={onRetry}>TRY AGAIN</button>}
  </div>
}

export function HeaderStrip({ deployment, chips, onOpenScenarioLab, loading = false, loadingSeconds = 0, loadError = '', onRetryLoad }: { deployment: MissionDeployment | null; chips: StatusChip[]; onOpenScenarioLab?: () => void; loading?: boolean; loadingSeconds?: number; loadError?: string; onRetryLoad?: () => void }) {
  const legacy = isLegacyDeployment(deployment)
  const routes = deployment?.intent.mission_plan?.aircraft.filter(item => item.route).length ?? 0
  const scenarioLab = onOpenScenarioLab ? <button type="button" className="inline-link" onClick={onOpenScenarioLab}>Open Scenario Lab</button> : null
  return <header className="mc-header panel" aria-label="Mission header" data-mc-panel="header">
    <div className="mc-header-main">
      <span className="eyebrow">LIVE OPERATIONS · PX4 SITL</span>
      <h3>{deployment ? deployment.scenario_title : loading ? 'Loading the deployed mission…' : 'No mission deployed'}</h3>
      <small>{deployment
        ? `${deploymentVersionLabel(deployment)} · ${legacy ? 'legacy (schema 1), no generated routes' : `schema 2 · ${routes} generated route${routes === 1 ? '' : 's'} on the map`} · hash ${deployment.scenario_version_hash.slice(0, 12)}`
        : loading ? 'Reading the latest deployment from the backend.' : 'Use Deploy to Mission Control in Scenario Lab to load a validated mission here.'}</small>
      {!deployment && loading && <LoadProgress seconds={loadingSeconds} error={loadError} onRetry={() => onRetryLoad?.()}/>}
      {!deployment && !loading && scenarioLab}
    </div>
    <div className="mc-header-status">
      <span className="mc-status-tag">{deployment ? 'DEPLOYED TO MISSION CONTROL' : loading ? 'LOADING' : 'NOT DEPLOYED'}</span>
      {deployment && <small>{deployment.execution_status.replace(/_/g, ' ').toLowerCase()} · not executing on PX4</small>}
    </div>
    <ConnectionChips chips={chips}/>
    {deployment && legacy && <p className="mc-header-note legacy" role="status">
      The latest deployment is a legacy (schema 1) mission saved before route planning existed. It has no generated routes, so none are drawn and it has no mission start.
      Plan and deploy a schema-2 mission to replace it. {scenarioLab}</p>}
    {deployment && !legacy && deployment.superseded && <p className="mc-header-note" role="status">
      A newer version{typeof deployment.latest_version_number === 'number' ? ` (v${deployment.latest_version_number})` : ''} of this scenario has been saved but not deployed.
      This page shows the deployed {deploymentVersionLabel(deployment).toLowerCase()}. {scenarioLab}</p>}
  </header>
}

export function SystemStatus({ chips, verified, withMission, openAlerts, notVerified = [] }: { chips: StatusChip[]; verified: number | null; withMission: number; openAlerts: number; notVerified?: Array<{ aircraft_id: string; reason: string }> }) {
  return <section className="panel mc-panel" aria-label="System status">
    <div className="panel-heading"><div><span className="eyebrow">SYSTEM STATUS</span><h3>Services</h3></div></div>
    <ul className="mc-status-list">{chips.map(chip => <li key={chip.key}><span className={`mc-dot ${chip.state}`} aria-hidden="true"/><span>{chip.label}</span><b>{chip.detail}</b></li>)}</ul>
    <dl className="mc-counts">
      <div><dt>Verified aircraft</dt><dd>{verified ?? NO_DATA}</dd></div>
      <div><dt>Aircraft with a mission</dt><dd>{withMission}</dd></div>
      <div><dt>Open alerts</dt><dd>{openAlerts}</dd></div>
    </dl>
    {notVerified.length > 0 && <ul className="mc-not-verified" aria-label="Aircraft that are not verified">{notVerified.map(item => <li key={item.aircraft_id}><b>{item.aircraft_id}</b> is not verified: {item.reason}</li>)}</ul>}
  </section>
}

const SEVERITY_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2 }

/**
 * The alerts, as a summary at the right end of the GPS threat band: the count, the most severe open alert in full (two lines at most) and a button for the whole list.
 * The list is never squeezed into a small scroll box: it opens inside the card, and the band grows only while it is open.
 */
const openAlerts = (alerts: Alert[], acknowledged: Set<string>) => alerts.filter(item => !acknowledged.has(item.id))

/** The alerts as one compact line: the count, the most severe open alert, and the toggle for the whole list (which the host shows wherever it has room). */
export function AlertsSummary({ alerts, acknowledged, expanded, onToggle }: { alerts: Alert[]; acknowledged: Set<string>; expanded: boolean; onToggle: () => void }) {
  const open = openAlerts(alerts, acknowledged)
  const top = [...open].sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3))[0] ?? null
  return <section className="mc-alerts" aria-label="Alerts">
    <div className="mc-alerts-head"><span className="eyebrow">ALERTS</span><b>Active alerts <span className="count-tag">{open.length}</span></b>
      {alerts.length > 0 && <button type="button" className="mc-alerts-toggle" aria-expanded={expanded} onClick={onToggle}>{expanded ? 'HIDE LIST' : `SHOW ALL ${alerts.length}`}</button>}</div>
    {alerts.length === 0 ? <div className="mc-empty"><CheckCircle2 size={16}/><span>No alerts from backend-reported state.</span></div>
      : top ? <p className={`mc-alerts-top ${top.severity}`} title={`${top.source}: ${top.message}`}><AlertTriangle size={13} aria-hidden="true"/><span><b>{top.source}</b> {top.message}</span></p>
        : <p className="mc-alerts-top acknowledged">All {alerts.length} acknowledged in this browser.</p>}
  </section>
}

export function AlertsList({ alerts, acknowledged, onAcknowledge }: { alerts: Alert[]; acknowledged: Set<string>; onAcknowledge: (id: string) => void }) {
  return <ul className="mc-alert-list" aria-label="All alerts">{alerts.map(alert => <li key={alert.id} className={`${alert.severity} ${acknowledged.has(alert.id) ? 'acknowledged' : ''}`}>
    <AlertTriangle size={14} aria-hidden="true"/><span><b>{alert.source}</b>{alert.message}</span>
    {!acknowledged.has(alert.id) && <button type="button" onClick={() => onAcknowledge(alert.id)} title="Client-side only: hides the alert in this browser session and does not notify the backend">ACKNOWLEDGE (this browser)</button>}
  </li>)}</ul>
}

/** Summary and list together as one panel (kept for pages that have no threat section to host the list). */
export function AlertsPanel({ alerts, acknowledged, onAcknowledge }: { alerts: Alert[]; acknowledged: Set<string>; onAcknowledge: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  return <div className="panel mc-panel"><AlertsSummary alerts={alerts} acknowledged={acknowledged} expanded={expanded} onToggle={() => setExpanded(value => !value)}/>
    {expanded && <AlertsList alerts={alerts} acknowledged={acknowledged} onAcknowledge={onAcknowledge}/>}</div>
}

export function FlightLog({ entries }: { entries: LogEntry[] }) {
  return <section className="panel mc-panel" aria-label="Flight log">
    <div className="panel-heading"><div><span className="eyebrow">FLIGHT LOG · SESSION LOG</span><h3>Observed events <span className="count-tag">{entries.length}</span></h3></div></div>
    <small className="mc-note">Mission execution events (start, upload, arm, take-off, waypoints, final state) come from the backend record. Link and health transitions are observed by this browser since the page opened.</small>
    {entries.length === 0 ? <div className="mc-empty"><span>No transitions observed yet.</span></div>
      : <ol className="mc-log" reversed>{[...entries].reverse().map(entry => <li key={entry.key} className={entry.kind}><time>{new Date(entry.time).toLocaleTimeString()}</time><span>{entry.message}</span></li>)}</ol>}
  </section>
}

export function BatteryPanel({ rows }: { rows: AircraftRow[] }) {
  return <section className="panel mc-panel" aria-label="Battery status">
    <div className="panel-heading"><div><span className="eyebrow">BATTERY STATUS</span><h3>Per aircraft</h3></div></div>
    {rows.length === 0 ? <div className="mc-empty"><BatteryWarning size={18}/><span>No aircraft.</span></div> : <ul className="mc-battery-list">{rows.map(row => {
      const percent = row.vehicle?.battery?.remaining_percent
      const tone = batteryTone(percent)
      return <li key={row.id} className={`tone-${tone}`}>
        {tone === 'none' ? <BatteryWarning size={14} aria-hidden="true"/> : <Battery size={14} aria-hidden="true"/>}
        <b>{row.id}</b>
        <span className="mc-bar" role="img" aria-label={`${row.id} battery ${num(percent, 0, '%')}`}><i style={{ width: `${typeof percent === 'number' ? Math.max(0, Math.min(100, percent)) : 0}%` }}/></span>
        <span>{num(percent, 0, '%')}</span><small>{num(row.vehicle?.battery?.voltage_v, 2, ' V')}</small>
      </li>
    })}</ul>}
    <small className="mc-note">Warning below {THRESHOLDS.batteryWarnPercent}%, critical below {THRESHOLDS.batteryCriticalPercent}%.</small>
  </section>
}

export function GazeboPanel({ rows, snapshot, error, children }: { rows: AircraftRow[]; snapshot: GazeboPoseSnapshot | null; error: string; children?: React.ReactNode }) {
  return <section className="panel mc-panel" aria-label="Gazebo panel">
    <div className="panel-heading"><div><span className="eyebrow">GAZEBO SIMULATION</span><h3><Box size={15}/> Pose verification</h3></div></div>
    <p className="mc-note">The native Gazebo window runs separately on the WSL desktop; this page only receives read-only model poses.</p>
    {error && <div className="mc-empty" role="status">{error}</div>}
    <table className="mc-table" aria-label="Gazebo pose per aircraft"><thead><tr><th>Aircraft</th><th>Gazebo model</th><th>Pose verified</th><th>Pose (x, y, z m)</th><th>Last update</th></tr></thead>
      <tbody>{rows.length === 0 ? <tr><td colSpan={5}>No aircraft.</td></tr> : rows.map(row => {
        const pose = row.pose
        const verified = Boolean(pose && pose.status === 'connected')
        return <tr key={row.id}><td>{row.id}</td><td>{row.gazeboModel ?? NO_DATA}</td><td className={verified ? 'ok' : 'warn'}>{verified ? 'yes' : 'no'}</td>
          <td>{pose ? `${pose.position_m.x.toFixed(2)}, ${pose.position_m.y.toFixed(2)}, ${pose.position_m.z.toFixed(2)}` : NO_DATA}</td>
          <td>{pose ? `${pose.telemetry_age_seconds.toFixed(1)} s ago (${pose.status})` : NO_DATA}</td></tr>
      })}</tbody></table>
    <small className="mc-note">World: {snapshot?.world ?? NO_DATA} · transport {snapshot?.transport.status ?? NO_DATA}</small>
    <div className="mc-video-slot" role="note"><Layers size={16}/><span>Embedded Gazebo view</span><small>Reserved for a future embedded view. No video or screen capture is streamed or faked here.</small></div>
    {children}
  </section>
}

export function DetailDrawer({ row }: { row: AircraftRow | null }) {
  if (!row) return null
  const vehicle = row.vehicle
  const position = vehicle?.position
  const item = (label: string, value: string) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  return <section className="mc-drawer" aria-label={`Details for ${row.id}`}>
    <div className="mc-drawer-head"><b>{row.id}</b><span>PX4 system {row.systemId ?? NO_DATA} · Gazebo {row.gazeboModel ?? NO_DATA}</span></div>
    <dl className="mc-drawer-grid">
      {item('Link', vehicle ? (row.stale ? `${vehicle.status} · STALE` : 'connected') : 'no telemetry')}
      {item('Flight mode', vehicle?.heartbeat?.flight_mode ?? NO_DATA)}
      {item('Armed', vehicle?.armed === null || vehicle?.armed === undefined ? NO_DATA : vehicle.armed ? 'armed' : 'disarmed')}
      {item('Altitude MSL / rel', `${num(position?.altitude_m, 1, ' m')} / ${num(position?.relative_altitude_m, 1, ' m')}`)}
      {item('Ground speed', num(vehicle?.velocity?.ground_speed_m_s, 2, ' m/s'))}
      {item('Heading', num(position?.heading_deg, 0, '°'))}
      {item('Latitude / longitude', position ? `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}` : NO_DATA)}
      {item('GPS', vehicle?.gps_raw ? (vehicle.gps_raw.valid ? `fix ${vehicle.gps_raw.fix_type} · ${vehicle.gps_raw.satellites_visible ?? '—'} sats` : 'no valid fix') : NO_DATA)}
      {item('Battery', `${num(vehicle?.battery?.remaining_percent, 0, '%')} · ${num(vehicle?.battery?.voltage_v, 2, ' V')}`)}
      {item('Last heartbeat', vehicle?.heartbeat_age_seconds == null ? NO_DATA : `${vehicle.heartbeat_age_seconds.toFixed(1)} s ago`)}
      {item('Role / priority', row.plan ? `${row.plan.role ?? 'none'} / ${row.plan.priority}${row.plan.reassignable ? ' · reassignable' : ''}` : 'not planned')}
      {item('Task', row.plan?.task_type?.replace(/_/g, ' ') ?? 'not planned')}
      {item('Route', routeSummary(row.plan))}
      {item('Gazebo pose', row.pose ? `${row.pose.position_m.x.toFixed(2)}, ${row.pose.position_m.y.toFixed(2)}, ${row.pose.position_m.z.toFixed(2)} m` : NO_DATA)}
    </dl>
    {row.plan?.route?.events.map(event => <small key={event.waypoint_seq} className="mc-note">Simulated {event.type} planned at +{event.planned_time_s} s (logged event only; no release command).</small>)}
  </section>
}

export function MapToolbar({ layers, onLayers, basemap, onBasemap, followControl, beacon, onFit }: {
  layers: MapLayers; onLayers: (next: MapLayers) => void; basemap: Basemap; onBasemap: (next: Basemap) => void
  followControl: ReactNode; beacon: ReactNode; onFit: () => void
}) {
  const toggle = (key: keyof MapLayers, label: string) => <label key={key} className="mc-toggle"><input type="checkbox" checked={layers[key]} onChange={event => onLayers({ ...layers, [key]: event.target.checked })}/>{label}</label>
  return <div className="mc-map-toolbar" role="toolbar" aria-label="Map tools">
    <button type="button" onClick={onFit}><Maximize2 size={13}/> FIT TO MISSION</button>
    {followControl}
    <label className="mc-toggle">BASEMAP<select aria-label="Basemap" value={basemap} onChange={event => onBasemap(event.target.value as Basemap)}>
      <option value="offline">Offline</option><option value="street">Street</option><option value="satellite">Satellite</option></select></label>
    {toggle('routes', 'Routes')}{toggle('geofence', 'Geofence')}{toggle('trails', 'Trails')}{toggle('labels', 'Labels')}
    {beacon}
    <ul className="mc-legend" aria-label="Legend">
      {(['primary', 'decoy', 'standby'] as const).map(role => <li key={role}><i style={{ background: ROLE_COLORS[role] }}/>{role} route (dashed)</li>)}
      <li><i className="geofence"/>max distance from start</li><li><i className="area"/>operating area</li><li><i className="drop"/>simulated drop point</li>
    </ul>
  </div>
}
