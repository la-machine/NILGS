// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// A draft's form (MVP-02): the parcel (optional while drafting, required to submit), the fields
// of its type, and its documents (one upload per category, once the draft is saved). "Save the
// draft" keeps it as it is; "Submit" saves, confirms, then submits once (Idempotency-Key): an
// incomplete draft stays a draft and every missing item is shown, in a summary and next to its
// field too. A draft changed in another tab overwrites nothing.
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../../shared/api/client'
import { fill } from '../../shared/i18n'
import { href, navigate } from '../../shared/router/router'
import type { PageContext } from '../../shared/session/types'
import { Button } from '../../shared/ui/Button'
import { Card } from '../../shared/ui/Card'
import { Field } from '../../shared/ui/Field'
import { Alert, Badge } from '../../shared/ui/Feedback'
import { useDialog } from '../../shared/ui/dialogContext'
import { DocumentsPanel } from '../documents'
import { errorMessage } from '../../shared/ui/errorMessage'
import { applicationsApi, isParcelReference, needsDeclaration, registersOf } from './api'
import type { Application, ApplicationType, Declaration } from './api'
import { cleanedDeclaration, emptyDeclaration } from './declaration'
import { checkDeclaration } from './declarationCheck'
import { DeclarationEditor } from './DeclarationEditor'
import { declarationProblemTexts } from './declarationText'
import { cleaned, hint, label, messages, missingItems, PARCEL_FIELD, typeName } from './form'
import type { ItemMessage } from './form'

export function DraftForm({ ctx, type, draft }: { ctx: PageContext; type: ApplicationType; draft: Application | null }) {
  const { texts, lang } = ctx
  const a = texts.applications
  const dialog = useDialog()
  const [values, setValues] = useState<Record<string, string>>(draft?.data ?? {})
  const [parcel, setParcel] = useState(draft?.parcelReference ?? '')
  const [saved, setSaved] = useState<{ id: string; version: number } | null>(draft ? { id: draft.id, version: draft.version } : null)
  // What the server answered, for the form as it then stood: it stops showing as soon as anything changes.
  const [answer, setAnswer] = useState<{ items: ItemMessage[]; for: readonly unknown[] } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState<'save' | 'submit' | 'delete' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // ADR-043: the persons of the case, for a type that registers a title.
  const declares = needsDeclaration(type)
  const registers = registersOf(type) ?? 'CREATION'
  const [declaration, setDeclaration] = useState<Declaration>(() => draft?.declaration ?? emptyDeclaration(registers))
  const [declarationProblems, setDeclarationProblems] = useState<string[]>(draft?.declarationProblems ?? [])
  // One key per form: a retry of the same creation or submission is answered once.
  const [createKey] = useState(() => crypto.randomUUID())
  const [submitKey] = useState(() => crypto.randomUUID())

  const parcelValue = parcel.trim().toUpperCase()
  // A mistyped reference is said once the field is left, never while it is still being typed.
  const [parcelLeft, setParcelLeft] = useState(false)
  const parcelShape = parcelLeft && parcelValue !== '' && !isParcelReference(parcelValue) ? a.items.PARCEL_REFERENCE_INVALID : null
  // Once a submission was attempted, every field of the declaration says what is wrong with it.
  const [showErrors, setShowErrors] = useState(false)
  const summaryRef = useRef<HTMLDivElement>(null)
  const summaryInView = () => requestAnimationFrame(() => {
    summaryRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    summaryRef.current?.focus({ preventScroll: true })
  })
  const declarationItems = (server: string[]): ItemMessage[] =>
    declarationProblemTexts(texts, declaration, registers, server).map((text) => ({ field: null, text }))
  // The summary: what the server answered, until the applicant changes anything; then, once a submission was
  // attempted, what the browser still finds, live, so that it shrinks as each point is fixed and never goes stale.
  const missingNow = messages(texts, lang, type, missingItems(type, values, parcel, isParcelReference))
  const declarationIncomplete = declares && checkDeclaration(declaration, registers).problems.length > 0
  const liveItems = showErrors ? missingNow.concat(declarationIncomplete ? declarationItems(declarationProblems) : []) : []
  const now = [values, parcel, declaration] as const
  const items = answer && answer.for.every((x, i) => x === now[i]) ? answer.items : []
  const setItems = (list: ItemMessage[]) => setAnswer({ items: list, for: now })
  const shownItems = items.length > 0 ? items : liveItems
  const errorFor = (key: string) => shownItems.filter((i) => i.field === key).map((i) => i.text).join(' ') || null

  const refused = (error: unknown) => {
    if (error instanceof ApiError && Array.isArray(error.body.items)) {
      const all = error.body.items as string[]
      const declared = all.filter((i) => i.startsWith('DECLARATION:')).map((i) => i.slice('DECLARATION:'.length))
      if (declared.length > 0) setDeclarationProblems(declared)
      const declarationRefused = declared.length > 0 || all.includes('DECLARATION_INVALID')
      setItems(messages(texts, lang, type, all.filter((i) => !i.startsWith('DECLARATION:') && i !== 'DECLARATION_INVALID'))
        .concat(declarationRefused ? declarationItems(declared) : []))
      if (declarationRefused) setShowErrors(true)
      summaryInView()
    } else if (error instanceof ApiError && error.code === 'STALE_VERSION') {
      setStale(true)
    } else {
      setFailure(errorMessage(texts, error))
    }
  }

  /** Saves the form; returns where the draft now stands. */
  const save = async (): Promise<{ id: string; version: number }> => {
    const body = { parcelReference: parcelValue || null, data: cleaned(values) }
    let at = saved
    if (!at) {
      const written = await applicationsApi.create({ typeCode: type.code, ...body }, createKey)
      at = { id: written.id, version: written.version }
      setSaved(at)
      if (!declares) return at
    }
    const updated = await applicationsApi.update(at.id, { expectedVersion: at.version, ...body,
      ...(declares ? { declaration: cleanedDeclaration(declaration, registers) } : {}) })
    const next = { id: updated.id, version: updated.version }
    setSaved(next)
    setDeclarationProblems(updated.declarationProblems ?? [])
    return next
  }

  const start = () => {
    setItems([])
    setFailure(null)
    setNotice(null)
  }

  const onSave = async (e: FormEvent) => {
    e.preventDefault()
    start()
    setBusy('save')
    try {
      const at = await save()
      setNotice(a.saved)
      if (!draft) navigate(href(['applications', at.id], { saved: '1' }), { replace: true })
    } catch (error) {
      refused(error)
    } finally {
      setBusy(null)
    }
  }

  const onSubmit = async () => {
    start()
    // What the browser can tell is missing is said at once, before the confirmation: the draft is still saved.
    if (missingNow.length > 0 || declarationIncomplete) {
      setShowErrors(true)
      summaryInView()
      setBusy('save')
      try {
        const at = await save()
        // The draft now exists: its address replaces "new", so that a reload opens it rather than a second draft.
        if (!draft) window.history.replaceState(null, '', href(['applications', at.id]))
      } catch (error) {
        refused(error)
      } finally {
        setBusy(null)
      }
      return
    }
    const ok = await dialog.confirm({
      title: a.confirmSubmitTitle, message: a.confirmSubmitText, confirmLabel: a.submit, cancelLabel: texts.common.cancel,
    })
    if (!ok) return
    setBusy('submit')
    try {
      const at = await save()
      const written = await applicationsApi.submit(at.id, at.version, submitKey)
      navigate(href(['applications', written.id], { submitted: written.reference ?? '' }), { replace: true })
    } catch (error) {
      refused(error)
    } finally {
      setBusy(null)
    }
  }

  const onDelete = async () => {
    if (!saved) return
    const ok = await dialog.confirm({
      title: a.confirmDeleteTitle, message: a.confirmDeleteText, confirmLabel: a.delete, cancelLabel: texts.common.cancel, tone: 'danger',
    })
    if (!ok) return
    setBusy('delete')
    try {
      await applicationsApi.remove(saved.id, saved.version)
      navigate(href(['applications'], { deleted: '1' }), { replace: true })
    } catch (error) {
      refused(error)
      setBusy(null)
    }
  }

  return (
    <form onSubmit={onSave} noValidate className="form" aria-label={typeName(lang, type)}>
      {notice && <Alert tone="success">{notice}</Alert>}
      {stale && (
        <Alert tone="warning" title={a.staleTitle}
          action={<Button size="sm" icon="refresh" onClick={() => window.location.reload()}>{a.reload}</Button>}>
          {a.staleText}
        </Alert>
      )}
      {failure && <Alert tone="danger">{failure}</Alert>}
      <div ref={summaryRef} tabIndex={-1} className="scroll-target">
        {shownItems.length > 0 && (
          <Alert tone="danger" title={shownItems.length === 1 ? a.itemsTitleOne : fill(a.itemsTitle, { n: shownItems.length })}>
            <ul className="item-summary">{shownItems.map((i, n) => <li key={n}>{i.text}</li>)}</ul>
          </Alert>
        )}
      </div>

      <Card title={a.parcelTitle} icon="parcel" description={a.parcelIntro}>
        <Field label={a.parcelReference} hint={a.parcelHint} error={errorFor(PARCEL_FIELD) ?? parcelShape}>
          <input value={parcel} onChange={(e) => setParcel(e.target.value)} onBlur={() => setParcelLeft(true)} maxLength={40} className="mono uppercase"
            autoComplete="off" spellCheck={false} />
        </Field>
      </Card>

      <Card title={a.formTitle} icon="file" description={typeName(lang, type)}>
        <div className="form">
          {type.requirements.fields.map((f) => {
            const value = values[f.key] ?? ''
            const set = (v: string) => setValues((current) => ({ ...current, [f.key]: v }))
            return (
              <Field key={f.key} label={label(lang, f)} hint={hint(lang, f) ?? undefined} error={errorFor(f.key)}
                required={f.required} requiredLabel={texts.common.required}>
                {f.kind === 'CHOICE'
                  ? (
                    <select value={value} onChange={(e) => set(e.target.value)}>
                      <option value="">{a.choose}</option>
                      {(f.options ?? []).map((o) => <option key={o.code} value={o.code}>{label(lang, o)}</option>)}
                    </select>
                  )
                  : f.kind === 'LONG_TEXT'
                    ? <textarea rows={5} value={value} maxLength={f.maxLength} onChange={(e) => set(e.target.value)} />
                    : <input value={value} maxLength={f.maxLength} onChange={(e) => set(e.target.value)} />}
              </Field>
            )
          })}
        </div>
      </Card>

      {declares && <DeclarationEditor texts={texts} value={declaration} onChange={(d) => { setDeclaration(d); setDeclarationProblems([]) }} problems={declarationProblems} registers={registers}
        showErrors={showErrors} />}

      {type.requirements.documents.length > 0 && saved && (
        <DocumentsPanel texts={texts} lang={lang} applicationId={saved.id} editable />
      )}
      {type.requirements.documents.length > 0 && !saved && (
        <Card title={a.documentsTitle} icon="upload" description={a.documentsIntro}>
          <ul className="document-list">
            {type.requirements.documents.map((d) => (
              <li key={d.code}>
                <span>{label(lang, d)}</span>
                <Badge tone={d.required ? 'warning' : 'neutral'}>{d.required ? a.required : a.optional}</Badge>
              </li>
            ))}
          </ul>
          <div className="form-actions start">
            <Button type="submit" variant="primary" icon="upload" busy={busy === 'save'} disabled={busy !== null || stale}>{a.saveToAddDocuments}</Button>
          </div>
        </Card>
      )}

      <div className="form-actions">
        {saved && (
          <Button variant="ghost" icon="trash" className="push-start" onClick={onDelete} busy={busy === 'delete'} disabled={busy !== null}>
            {a.delete}
          </Button>
        )}
        <Button type="submit" icon="check" busy={busy === 'save'} disabled={busy !== null || stale}>{a.saveDraft}</Button>
        <Button variant="primary" icon="arrowRight" onClick={onSubmit} busy={busy === 'submit'} disabled={busy !== null || stale}>
          {a.submit}
        </Button>
      </div>
    </form>
  )
}
