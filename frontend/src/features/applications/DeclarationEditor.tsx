// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// The applicant's declaration (ADR-043), for a type that registers a title: in what capacity they apply, the persons of
// the case with their explicit roles, the shares each intended owner holds (from the documents, never split equally by
// default), and whom each representative represents. For a transfer (ADR-042 step 6, D37), the transferors (holders of
// the title who transfer) and the transferees (the new owners, with the shares the deed gives them), never both for one
// person. DEMO data only; nothing here is verified: the office transcribes each person from the documents presented at
// the counter, and a second officer checks the transcription.
//
// The declaration is checked as the applicant types (declarationCheck.ts): the summary lists what is still to complete,
// naming the person, and each field says its own problem once it has been left, or once a submission was attempted
// (`showErrors`). What the server still refuses, beyond what the browser checks, is listed when the browser finds nothing.
import { useState } from 'react'
import { fill } from '../../shared/i18n'
import type { Texts } from '../../shared/i18n'
import { Button } from '../../shared/ui/Button'
import { Card } from '../../shared/ui/Card'
import { Alert } from '../../shared/ui/Feedback'
import { Field } from '../../shared/ui/Field'
import type { Declaration, DeclaredPerson, Registers } from './api'
import { INTERESTS, ownerRole, representable, rolesFor } from './declaration'
import { checkDeclaration } from './declarationCheck'
import { checkText, problemText, whoIs } from './declarationText'

export function DeclarationEditor({ texts, value, onChange, problems, registers = 'CREATION', showErrors = false }: {
  texts: Texts; value: Declaration; onChange: (d: Declaration) => void; problems: string[]; registers?: Registers; showErrors?: boolean
}) {
  const k = texts.declaration
  const transfer = registers === 'TRANSFER'
  const roles = rolesFor(registers)
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const touch = (key: string) => setTouched((t) => (t.has(key) ? t : new Set(t).add(key)))
  const shown = (key: string) => showErrors || touched.has(key)
  const check = checkDeclaration(value, registers)
  const listed = check.problems.length > 0 ? check.problems : problems

  const set = (patch: Partial<Declaration>) => onChange({ ...value, ...patch })
  const setPerson = (i: number, patch: Partial<DeclaredPerson>) => set({ persons: value.persons.map((p, n) => (n === i ? { ...p, ...patch } : p)) })
  const nextRef = () => {
    let n = value.persons.length + 1
    while (value.persons.some((p) => p.ref === `p${n}`)) n++
    return `p${n}`
  }
  const owners = value.persons.filter((p) => p.roles.includes(ownerRole(registers)))
  const coverable = value.persons.filter((p) => representable(registers).some((r) => p.roles.includes(r)))
  const reps = value.persons.filter((p) => p.roles.includes('REPRESENTATIVE'))
  const nameOf = (ref: string) => whoIs(texts, value, ref)
  const shareOf = (ref: string) => value.shares.find((s) => s.person === ref)
  // One owner holds the whole by default; several are co-owners. The fraction is always the applicant's to give.
  const defaultInterest = owners.length === 1 ? 'OWNERSHIP' : 'CO_OWNERSHIP'
  const setShare = (ref: string, patch: Partial<{ interest: string; shareNum: string; shareDen: string; usufructTerm: string; usufructUntil: string }>) => {
    const current = shareOf(ref) ?? { person: ref, interest: defaultInterest, shareNum: '', shareDen: '' }
    set({ shares: [...value.shares.filter((s) => s.person !== ref), { ...current, ...patch }] })
  }
  const mandateOf = (ref: string) => value.mandates.find((m) => m.representative === ref)
  const toggleRepresented = (rep: string, owner: string, on: boolean) => {
    const current = mandateOf(rep) ?? { representative: rep, represents: [], scope: 'APPLY' }
    const represents = on ? [...current.represents, owner] : current.represents.filter((r) => r !== owner)
    set({ mandates: [...value.mandates.filter((m) => m.representative !== rep), { ...current, represents }] })
  }
  const issue = (code: string | undefined) => (code ? checkText(texts, code) : null)

  return (
    <Card title={k.title} icon="users" description={transfer ? k.transferIntro : k.intro}>
      <Alert tone="warning" title={k.demoTitle}>{k.demoText}</Alert>
      {listed.length > 0
        ? (
          <Alert tone={showErrors ? 'danger' : 'info'} title={k.problemsTitle}>
            <p className="small">{k.problemsLead}</p>
            <ul className="item-summary" data-declaration-problems>
              {listed.map((p) => <li key={p}>{problemText(texts, p, nameOf)}</li>)}
            </ul>
          </Alert>
        )
        : <Alert tone="success" title={k.completeTitle}>{k.completeText}</Alert>}

      <Field label={k.capacity} hint={transfer ? undefined : k.capacityHint}>
        <select value={value.capacity} onChange={(e) => set({ capacity: e.target.value as Declaration['capacity'] })}>
          {(['SELF', 'ON_BEHALF_OF_ONE', 'ON_BEHALF_OF_SEVERAL'] as const).map((c) => (
            <option key={c} value={c}>{transfer ? k.transferCapacities[c] : k.capacities[c]}</option>
          ))}
        </select>
      </Field>

      <h3>{k.personsTitle}</h3>
      <div className="declared-persons">
        {value.persons.map((p, i) => {
          const errors = check.persons[p.ref] ?? {}
          const at = (field: string) => `${p.ref}.${field}`
          return (
            <fieldset key={p.ref} className="fieldset" data-declared-person={p.ref}>
              <legend>{fill(k.personLegend, { ref: String(i + 1) })}{p.fullName.trim() ? ` — ${p.fullName.trim()}` : ''}</legend>
              <fieldset aria-describedby={errors.roles ? `${p.ref}-roles-error` : undefined}>
                <legend className="field-label">{k.rolesLegend}</legend>
                <div className="role-choices">
                  {roles.map((r) => (
                    <label key={r} className="checkbox">
                      <input type="checkbox" checked={p.roles.includes(r)}
                        onChange={(e) => setPerson(i, { roles: e.target.checked ? [...p.roles, r] : p.roles.filter((x) => x !== r) })} />
                      {k.roles[r]}
                    </label>
                  ))}
                </div>
                {errors.roles && <p id={`${p.ref}-roles-error`} className="field-error">{issue(errors.roles)}</p>}
              </fieldset>
              <div className="form-grid">
                <Field label={k.fullName} hint={k.nameHint} required requiredLabel={texts.common.required}
                  error={shown(at('fullName')) ? issue(errors.fullName) : null}>
                  <input value={p.fullName} maxLength={200} autoComplete="off"
                    onChange={(e) => setPerson(i, { fullName: e.target.value })} onBlur={() => touch(at('fullName'))} />
                </Field>
                <Field label={k.identityKind}>
                  <select value={p.identityKind} onChange={(e) => setPerson(i, { identityKind: e.target.value })}>
                    {['NATIONAL_ID', 'PASSPORT', 'RESIDENCE_PERMIT'].map((o) => <option key={o} value={o}>{(k.identityKinds as Record<string, string>)[o] ?? o}</option>)}
                  </select>
                </Field>
                <Field label={k.identityNumber} hint={k.numberHint} required requiredLabel={texts.common.required}
                  error={shown(at('identityNumber')) ? issue(errors.identityNumber) : null}>
                  <input value={p.identityNumber} maxLength={64} autoComplete="off" spellCheck={false}
                    onChange={(e) => setPerson(i, { identityNumber: e.target.value })} onBlur={() => touch(at('identityNumber'))} />
                </Field>
                {p.roles.includes('APPLICANT') && (
                  <Field label={k.phone} hint={k.phoneHint} required requiredLabel={texts.common.required}
                    error={shown(at('phone')) ? issue(errors.phone) : null}>
                    <input type="tel" value={p.phone ?? ''} maxLength={24} autoComplete="tel"
                      onChange={(e) => setPerson(i, { phone: e.target.value })} onBlur={() => touch(at('phone'))} />
                  </Field>
                )}
              </div>
              {value.persons.length > 1 && (
                <div className="form-actions start">
                  <Button variant="ghost" icon="trash" onClick={() => set({ persons: value.persons.filter((_, n) => n !== i) })}>{k.removePerson}</Button>
                </div>
              )}
            </fieldset>
          )
        })}
      </div>
      {value.persons.length < 20 && (
        <div className="form-actions start">
          <Button variant="secondary" icon="plus" onClick={() => set({ persons: [...value.persons, { ref: nextRef(), kind: 'NATURAL_PERSON', roles: [ownerRole(registers)],
            fullName: '', identityKind: 'NATIONAL_ID', identityNumber: '' }] })}>{k.addPerson}</Button>
        </div>
      )}

      {owners.length > 0 && (
        <>
          <h3>{transfer ? k.transferSharesTitle : k.sharesTitle}</h3>
          <p className="muted small">{transfer ? k.transferSharesIntro : k.sharesIntro}</p>
          {owners.map((o) => {
            const s = shareOf(o.ref)
            const at = `${o.ref}.share`
            const error = shown(at) ? issue(check.shares[o.ref]) : null
            return (
              <div key={o.ref} data-declared-share={o.ref}>
                <div className="form form-inline share-row" onBlur={() => touch(at)}>
                  <span className="share-owner">{nameOf(o.ref)}</span>
                  <select aria-label={fill(k.interestOf, { name: nameOf(o.ref) })} value={s?.interest ?? defaultInterest}
                    onChange={(e) => setShare(o.ref, { interest: e.target.value })}>
                    {INTERESTS.map((x) => <option key={x} value={x}>{k.interests[x]}</option>)}
                  </select>
                  <input aria-label={fill(k.shareNumOf, { name: nameOf(o.ref) })} inputMode="numeric" className="share-part"
                    value={s?.shareNum ?? ''} aria-invalid={error ? true : undefined} onChange={(e) => setShare(o.ref, { shareNum: e.target.value })} />
                  <span aria-hidden="true">/</span>
                  <input aria-label={fill(k.shareDenOf, { name: nameOf(o.ref) })} inputMode="numeric" className="share-part"
                    value={s?.shareDen ?? ''} aria-invalid={error ? true : undefined} onChange={(e) => setShare(o.ref, { shareDen: e.target.value })} />
                  {s?.interest === 'USUFRUCT' && (
                    <>
                      <select aria-label={fill(k.termOf, { name: nameOf(o.ref) })} value={s.usufructTerm ?? 'LIFE'}
                        onChange={(e) => setShare(o.ref, { usufructTerm: e.target.value })}>
                        <option value="LIFE">{texts.parties.termLife}</option><option value="UNTIL">{texts.parties.termUntilOption}</option>
                      </select>
                      {s.usufructTerm === 'UNTIL' && (
                        <input type="date" aria-label={fill(k.termDateOf, { name: nameOf(o.ref) })} value={s.usufructUntil ?? ''}
                          onChange={(e) => setShare(o.ref, { usufructUntil: e.target.value })} />
                      )}
                    </>
                  )}
                </div>
                {error && <p className="field-error">{error}</p>}
              </div>
            )
          })}
        </>
      )}

      {reps.length > 0 && (
        <>
          <h3>{k.mandatesTitle}</h3>
          <p className="muted small">{k.mandatesIntro}</p>
          {reps.map((r) => (
            <fieldset key={r.ref} className="fieldset" data-declared-mandate={r.ref}>
              <legend>{fill(k.representsLegend, { name: nameOf(r.ref) })}</legend>
              <div className="role-choices">
                {coverable.filter((o) => o.ref !== r.ref).map((o) => (
                  <label key={o.ref} className="checkbox">
                    <input type="checkbox" checked={mandateOf(r.ref)?.represents.includes(o.ref) ?? false}
                      onChange={(e) => toggleRepresented(r.ref, o.ref, e.target.checked)} />
                    {nameOf(o.ref)}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </>
      )}
    </Card>
  )
}
