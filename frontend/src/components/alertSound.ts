/** The GPS-threat alert sound. Browsers only let a page make sound after the person has clicked or pressed a key on it, so ONE audio context is created and resumed on the
 *  first such gesture anywhere on the page; before that the tones cannot be heard and the control says so. Every tone that is asked for is recorded (for the browser checks). */
export type SoundLevel = 'watch' | 'suspected' | 'confirmed' | 'critical'
export type AudioState = 'ready' | 'locked' | 'unavailable'

/** Beeps per level: pitch (Hz), number of beeps, loudness. Watch is one soft low beep; each step up is higher, longer and louder. */
export const TONES: Record<SoundLevel, { frequency: number; beeps: number; gain: number }> = {
  watch: { frequency: 523, beeps: 1, gain: 0.05 },
  suspected: { frequency: 660, beeps: 2, gain: 0.07 },
  confirmed: { frequency: 784, beeps: 3, gain: 0.09 },
  critical: { frequency: 932, beeps: 4, gain: 0.1 },
}
export type SoundRecord = { at: number; level: SoundLevel; aircraft: string; heard: boolean }

let context: AudioContext | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(listener => listener())

function audioClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ?? null
}

export function audioState(): AudioState {
  if (!audioClass()) return 'unavailable'
  return context && context.state === 'running' ? 'ready' : 'locked'
}

/** Create or resume the audio context. Call it from a click or key press. */
export function unlockAudio(): void {
  const Context = audioClass()
  if (!Context) return
  try {
    if (!context) { context = new Context(); context.onstatechange = tell }
    if (context.state !== 'running') void context.resume().then(tell).catch(() => undefined)
    tell()
  } catch { /* no sound where the browser blocks it */ }
}

let installed = false
export function installAudioUnlock(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  const first = () => { unlockAudio() }
  window.addEventListener('pointerdown', first, true)
  window.addEventListener('keydown', first, true)
}

export function onAudioState(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Play the tone of one level, once. Returns whether it could actually be heard. */
export function playLevel(level: SoundLevel, aircraft: string): boolean {
  const heard = audioState() === 'ready'
  if (typeof window !== 'undefined') {
    const log = ((window as unknown as { __trinetraSound?: SoundRecord[] }).__trinetraSound ??= [])
    log.push({ at: Date.now(), level, aircraft, heard })
    if (log.length > 200) log.shift()
  }
  if (!heard || !context) return false
  try {
    const tone = TONES[level]
    const gain = context.createGain(); gain.gain.value = tone.gain; gain.connect(context.destination)
    for (let index = 0; index < tone.beeps; index += 1) {
      const oscillator = context.createOscillator(); oscillator.frequency.value = tone.frequency; oscillator.connect(gain)
      oscillator.start(context.currentTime + index * 0.24); oscillator.stop(context.currentTime + index * 0.24 + 0.16)
    }
    return true
  } catch { return false }
}

export const LEVEL_RANK: Record<SoundLevel, number> = { watch: 1, suspected: 2, confirmed: 3, critical: 4 }
const BY_RANK: SoundLevel[] = ['watch', 'suspected', 'confirmed', 'critical']
/** A level must be quiet this long before the same level sounds again (a flickering score does not repeat the sound). */
export const QUIET_RESET_MS = 10_000

export type SoundMemory = Record<string, { peak: number; quietSince: number | null }>

/** One aircraft's newest reading -> the level to sound now, or null. It sounds only when the level rises above the highest one already sounded since the last quiet spell. */
export function nextSound(memory: SoundMemory, aircraft: string, reading: { probability: number; tier: string }, thresholds: { watch: number; act: number; confirmed: number }, now: number): SoundLevel | null {
  const rank = reading.tier === 'Critical' ? 4 : reading.probability >= thresholds.confirmed ? 3 : reading.probability >= thresholds.act ? 2 : reading.probability >= thresholds.watch ? 1 : 0
  const state = (memory[aircraft] ??= { peak: 0, quietSince: null })
  if (rank === 0) {
    state.quietSince ??= now
    if (now - state.quietSince >= QUIET_RESET_MS) state.peak = 0
    return null
  }
  state.quietSince = null
  if (rank <= state.peak) return null
  state.peak = rank
  return BY_RANK[rank - 1]
}
