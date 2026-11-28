// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Reading the geometry an officer supplies. A Feature or a one-feature collection is reduced to
// its geometry; nothing else is checked here: PostGIS validates on the server.
import { inspect } from '../maps'
import type { GeometryFacts } from '../maps'
import type { Srid } from './api'

/** The geometry object to send, or an error code when the text is not JSON. */
export function geometryOf(text: string): { geometry?: unknown; error?: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { error: 'GEOMETRY_MALFORMED' }
  }
  const value = parsed as { type?: string; geometry?: unknown; features?: { geometry?: unknown }[] }
  if (value?.type === 'Feature') return { geometry: value.geometry }
  if (value?.type === 'FeatureCollection') {
    return value.features?.length === 1 ? { geometry: value.features[0].geometry } : { error: 'GEOMETRY_ONE_FEATURE' }
  }
  return { geometry: parsed }
}

export interface GeometryValue { srid: Srid; text: string }

/** What the typed text currently is: nothing yet, unreadable, or a geometry with its facts. */
export type GeometryReading =
  | { state: 'empty' }
  | { state: 'error'; code: string }
  | { state: 'unsupported' }
  | { state: 'ok'; geometry: unknown; facts: GeometryFacts }

export function readGeometry(value: GeometryValue): GeometryReading {
  if (!value.text.trim()) return { state: 'empty' }
  const parsed = geometryOf(value.text)
  if (parsed.error) return { state: 'error', code: parsed.error }
  const facts = inspect(parsed.geometry, value.srid)
  return facts ? { state: 'ok', geometry: parsed.geometry, facts } : { state: 'unsupported' }
}

/** One point per line, as a surveyor's list gives them: x then y (longitude then latitude, or east then north). */
export type CoordinateListResult = { geojson: string } | { error: 'TOO_FEW_POINTS' } | { error: 'LINE_UNREADABLE'; line: number }

const NUMBER = /^[-+]?\d+(?:[.,]\d+)?$/

/** A line's two numbers: "x y", "x;y", "x<TAB>y", "x, y" or "x,y"; decimals with a point, or a comma when unambiguous. */
function pointOf(line: string): [number, number] | null {
  const trimmed = line.trim()
  let parts = trimmed.split(/\s*[;\t]\s*|\s+/).filter(Boolean)
  if (parts.length === 2 && parts[0].endsWith(',')) parts = [parts[0].slice(0, -1), parts[1]]
  if (parts.length === 1) {
    const commas = trimmed.split(',')
    if (commas.length === 2) parts = commas
    else if (commas.length === 4) parts = [`${commas[0]}.${commas[1]}`, `${commas[2]}.${commas[3]}`]
  }
  if (parts.length !== 2 || !parts.every((p) => NUMBER.test(p))) return null
  return [Number(parts[0].replace(',', '.')), Number(parts[1].replace(',', '.'))]
}

/** A list of corners to a GeoJSON Polygon, closed if the last line does not repeat the first. Blank lines are skipped. */
export function coordinatesToGeoJson(text: string): CoordinateListResult {
  const ring: [number, number][] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const point = pointOf(lines[i])
    if (!point) return { error: 'LINE_UNREADABLE', line: i + 1 }
    ring.push(point)
  }
  const [first, last] = [ring[0], ring[ring.length - 1]]
  if (ring.length > 0 && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]])
  if (ring.length < 4) return { error: 'TOO_FEW_POINTS' }
  return { geojson: JSON.stringify({ type: 'Polygon', coordinates: [ring] }) }
}

/**
 * The ring of a one-ring polygon (a Polygon, or a MultiPolygon of one, as the server stores it) as a list of corners,
 * the closing point left out; null for anything a list cannot say (several parts, holes).
 */
export function geoJsonToCoordinates(text: string): string | null {
  const parsed = geometryOf(text)
  const g = parsed.geometry as { type?: string; coordinates?: unknown[] } | undefined
  if (!g || !Array.isArray(g.coordinates)) return null
  const polygon = (g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' && g.coordinates.length === 1 ? g.coordinates[0] : null) as number[][][] | null
  if (!Array.isArray(polygon) || polygon.length !== 1 || !Array.isArray(polygon[0])) return null
  const ring = polygon[0]
  const open = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring
  return open.map((p) => `${p[0]} ${p[1]}`).join('\n')
}
