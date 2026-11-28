// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Why the server refused a boundary, in plain words. PostGIS says it in its own terms (ST_IsValidReason, for example
// "Self-intersection[11.50015 3.87015]"); a known reason is said as an officer would, with the point it names, and
// anything else is shown as the server gave it.
import { fill } from '../../shared/i18n'
import type { Texts } from '../../shared/i18n'

const AT = /^(.*?)\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\]\s*$/

export function explainReason(texts: Texts, detail: string): string {
  const p = texts.parcel
  const at = AT.exec(detail)
  const reason = (at ? at[1] : detail).trim()
  const known: Record<string, string> = {
    'Self-intersection': p.reasonSelfIntersection,
    'Ring Self-intersection': p.reasonSelfIntersection,
    'Too few points in geometry component': p.reasonTooFew,
    'Hole lies outside shell': p.reasonHoleOutside,
    'Nested shells': p.reasonNested,
    'Interior is disconnected': p.reasonDisconnected,
  }
  const plain = known[reason]
  if (!plain) return fill(p.serverReason, { reason: detail })
  return at ? `${plain} ${fill(p.reasonNear, { x: at[2], y: at[3] })}` : plain
}