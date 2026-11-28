// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// The boundary of a parcel as the officer supplies it: the coordinate system, chosen in plain words, then the corners
// one per line (the default), or GeoJSON pasted or read from a file (.geojson, .json). As it is typed, the field
// says what it sees (shape, vertices, closed rings, whether the numbers look like the chosen
// system). It never changes the text: what is sent is what was typed, and PostGIS validates
// on the server; its reason is shown here if it refuses.
import { useId, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { GeometryFacts } from '../maps'
import { fill } from '../../shared/i18n'
import type { Texts } from '../../shared/i18n'
import { Icon } from '../../shared/ui/Icon'
import type { Srid } from './api'
import { coordinatesToGeoJson, geoJsonToCoordinates, readGeometry } from './geometry'
import { explainReason } from './reasons'
import type { GeometryValue } from './geometry'
import { FileInput } from '../../shared/ui/FileInput'

export function GeometryInput({ texts, value, onChange, error, detail }: {
  texts: Texts; value: GeometryValue; onChange: (value: GeometryValue) => void
  /** The server's refusal, shown next to the text. */
  error?: string | null; detail?: string
}) {
  const id = useId()
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const p = texts.parcel
  const reading = readGeometry(value)
  const errors: Record<string, string> = texts.errors

  const readFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2_000_000) {
      setFileName(null)
      setFileProblem(p.fileTooLarge)
      return
    }
    setFileProblem(null)
    void file.text().then((text) => {
      setFileName(file.name)
      onChange({ ...value, text })
    })
  }

  const systems: { srid: Srid; title: string; text: string }[] = [
    { srid: 4326, title: p.crs4326Title, text: p.crs4326Text },
    { srid: 32632, title: p.crs32632Title, text: p.crs32632Text },
    { srid: 32633, title: p.crs32633Title, text: p.crs32633Text },
  ]

  const localProblem = reading.state === 'error' ? errors[reading.code] : reading.state === 'unsupported' ? errors.GEOMETRY_TYPE_UNSUPPORTED : null

  // Two ways in: a list of corners, one per line, as a surveyor has them (the default), or GeoJSON pasted or read from a
  // file. The list is turned into a GeoJSON Polygon, which is what is sent; nothing else is changed.
  const [mode, setMode] = useState<'list' | 'geojson'>(() => (value.text.trim() && geoJsonToCoordinates(value.text) === null ? 'geojson' : 'list'))
  const [list, setList] = useState(() => geoJsonToCoordinates(value.text) ?? '')
  const listResult = list.trim() ? coordinatesToGeoJson(list) : null
  const listProblem = listResult && 'error' in listResult
    ? listResult.error === 'TOO_FEW_POINTS' ? p.listTooFew : fill(p.listLineUnreadable, { line: listResult.line })
    : null
  const typeList = (text: string) => {
    setList(text)
    const result = text.trim() ? coordinatesToGeoJson(text) : null
    onChange({ ...value, text: result && 'geojson' in result ? result.geojson : '' })
  }
  const switchMode = (next: 'list' | 'geojson') => {
    if (next === 'list') setList(geoJsonToCoordinates(value.text) ?? '')
    setMode(next)
  }

  return (
    <div className="geometry-input">
      <fieldset className="choice-group">
        <legend className="field-label">{texts.crs}</legend>
        <p className="field-hint">{p.crsHelp}</p>
        <div className="choice-cards">
          {systems.map((s) => (
            <label key={s.srid} className={value.srid === s.srid ? 'choice-card selected' : 'choice-card'}>
              <input type="radio" name={`${id}-crs`} value={s.srid} checked={value.srid === s.srid}
                onChange={() => onChange({ ...value, srid: s.srid })} />
              <span>
                <span className="choice-title">{s.title}</span>
                <span className="choice-text">{s.text}</span>
                <span className="choice-code">EPSG:{s.srid}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="segmented" aria-describedby={`${id}-mode-hint`}>
        <legend className="field-label">{p.entryMode}</legend>
        <div className="segmented-options">
          {(['list', 'geojson'] as const).map((m) => (
            <label key={m} className={mode === m ? 'segmented-option selected' : 'segmented-option'}>
              <input type="radio" name={`${id}-mode`} value={m} checked={mode === m} onChange={() => switchMode(m)} />
              {m === 'list' ? p.entryList : p.entryGeoJson}
            </label>
          ))}
        </div>
        <p id={`${id}-mode-hint`} className="field-hint">{mode === 'list' ? p.entryListHint : p.entryGeoJsonHint}</p>
      </fieldset>

      {mode === 'list' && (
        <div className="field">
          <label htmlFor={`${id}-list`} className="field-label">
            {value.srid === 4326 ? p.listLabelDegrees : p.listLabelMetres}<span className="field-required" aria-hidden="true"> *</span>
          </label>
          <textarea id={`${id}-list`} required rows={7} spellCheck={false} className="mono" value={list}
            aria-invalid={error || listProblem ? true : undefined}
            aria-describedby={`${id}-list-hint ${id}-check`}
            onChange={(e) => typeList(e.target.value)} />
          <p id={`${id}-list-hint`} className="field-hint">{p.listHint}</p>
        </div>
      )}

      {mode === 'geojson' && (
        <>
          <div className="field">
            <label htmlFor={`${id}-file`} className="field-label">{texts.geoJsonFile}</label>
            <FileInput id={`${id}-file`} accept=".geojson,.json,application/geo+json,application/json" onChange={readFile} />
            {fileName && <p className="field-hint"><Icon name="file" size={14} /> {fill(p.fileLoaded, { name: fileName })}</p>}
            {fileProblem && <p className="field-error">{fileProblem}</p>}
          </div>
          <div className="field">
            <label htmlFor={`${id}-text`} className="field-label">
              {texts.geoJsonText}<span className="field-required" aria-hidden="true"> *</span>
            </label>
            <textarea id={`${id}-text`} required rows={7} spellCheck={false} className="mono" value={value.text}
              aria-invalid={error || localProblem ? true : undefined}
              aria-describedby={`${id}-hint ${id}-check`}
              onChange={(e) => onChange({ ...value, text: e.target.value })} />
            <p id={`${id}-hint`} className="field-hint">{texts.geometryHint}</p>
          </div>
        </>
      )}

      <div id={`${id}-check`} aria-live="polite">
        {error && (
          <div className="field-error-block">
            <p className="field-error">{error}</p>
            {detail && <p className="field-error-explained">{explainReason(texts, detail)}</p>}
          </div>
        )}
        {!error && mode === 'list' && listProblem && <p className="field-error">{listProblem}</p>}
        {!error && mode === 'geojson' && localProblem && <p className="field-error">{localProblem}</p>}
        {reading.state === 'ok' && <Facts texts={texts} facts={reading.facts} />}
      </div>
    </div>
  )
}

function Facts({ texts, facts }: { texts: Texts; facts: GeometryFacts }) {
  const p = texts.parcel
  return (
    <ul className="facts">
      <li className="fact-ok"><Icon name="check" size={14} />
        {fill(p.factShape, { type: facts.type, polygons: facts.polygons, vertices: facts.vertices })}
      </li>
      {facts.openRings > 0
        ? <li className="fact-warn"><Icon name="alert" size={14} />{fill(p.factOpen, { n: facts.openRings })}</li>
        : <li className="fact-ok"><Icon name="check" size={14} />{p.factClosed}</li>}
      {facts.tooFew > 0 && <li className="fact-warn"><Icon name="alert" size={14} />{p.factTooFew}</li>}
      {facts.crossings > 0 && <li className="fact-warn"><Icon name="alert" size={14} />{p.factCrossing}</li>}
      {facts.unitMismatch && <li className="fact-warn"><Icon name="alert" size={14} />{p.factUnits}</li>}
    </ul>
  )
}
