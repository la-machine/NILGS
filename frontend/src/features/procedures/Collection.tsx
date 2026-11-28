// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// A registered case's DEMO notice of registration and its collection (ADR-042 step 7, §6), on the procedure panel. The
// registration and the notice (or "not yet issued", or revoked, with "Issue the notice" for a counter officer of the
// office); once the notice is valid, "Ready for collection" and the counter officer's form: the date, the holder, the
// holder in person presenting the identity the register holds, or a representative with their own identity and their
// authority document's reference. A second counter officer then confirms it by typing the identity number they see
// presented (never shown back, never the recorder), or either rejects a wrong record with a reason. The server decides
// everything again.
import { useState } from 'react'
import { fill } from '../../shared/i18n'
import type { Lang, Texts } from '../../shared/i18n'
import { Button } from '../../shared/ui/Button'
import { Alert, Badge } from '../../shared/ui/Feedback'
import { Field } from '../../shared/ui/Field'
import { errorMessage } from '../../shared/ui/errorMessage'
import { proceduresApi } from './api'
import type { CaseProcedure, Collection, NewDelivery, RecipientKind } from './api'

export function CollectionSection({ texts, lang, data, onSaved }: {
  texts: Texts; lang: Lang; data: CaseProcedure; onSaved: (d: CaseProcedure) => void
}) {
  const k = texts.procedures
  const c = data.collection
  const [recording, setRecording] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [presented, setPresented] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [why, setWhy] = useState('')
  if (!c) return null
  const pending = c.delivery?.status === 'PENDING'

  const review = async (send: () => Promise<CaseProcedure>) => {
    setBusy(true)
    setFailure(null)
    try {
      const d = await send()
      setPresented('')
      setWhy('')
      setRejecting(false)
      onSaved(d)
    } catch (e) {
      setFailure(errorMessage(texts, e))
    } finally {
      setBusy(false)
    }
  }
  const day = (iso: string) => new Date(iso).toLocaleDateString(lang)

  const issue = async () => {
    setBusy(true)
    setFailure(null)
    try {
      await proceduresApi.issueNotice(data.id)
      onSaved(await proceduresApi.read(data.id))
    } catch (e) {
      setFailure(errorMessage(texts, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="stack" data-collection data-notice={c.noticeNumber ?? 'none'}>
      <h3>{k.collectionTitle}</h3>
      <p className="small">{fill(c.kind === 'TRANSFER' ? k.collectionTransfer : k.collectionCreation,
        { number: c.titleNumber, inscription: String(c.inscriptionNumber), date: day(c.registeredAt) })}</p>
      {failure && <Alert tone="danger">{failure}</Alert>}
      {c.noticeNumber
        ? (
          <div className="small" data-notice-line>
            {fill(k.registrationNoticeLine, { number: c.noticeNumber, date: day(c.noticeIssuedAt ?? c.registeredAt) })}
            {c.noticeStatus === 'VALID'
              ? <>{' · '}<a href={proceduresApi.noticeFileUrl(data.id)}>{k.noticeDownload}</a></>
              : (
                <Alert tone="warning">
                  <span data-notice-revoked>{k.noticeNotValid}</span>
                  {c.mayIssueNotice && (
                    <div className="form-actions start">
                      <Button icon="signature" onClick={issue} busy={busy} disabled={busy}>{k.noticeNew}</Button>
                    </div>
                  )}
                </Alert>
              )}
          </div>
        )
        : (
          <Alert tone="warning">
            <span data-notice-missing>{k.noticeNotIssued}</span>
            {c.mayIssueNotice && (
              <div className="form-actions start">
                <Button icon="signature" onClick={issue} busy={busy} disabled={busy}>{k.noticeRetry}</Button>
              </div>
            )}
          </Alert>
        )}
      {c.deliveryRequired && <Delivered texts={texts} lang={lang} collection={c} />}
      {c.deliveryRequired && !c.delivery && c.deliveryProblem === null && !recording && (
        <div className="exception-head">
          <Badge tone="info">{k.readyForCollection}</Badge>
          <Button variant="primary" onClick={() => setRecording(true)}>{k.recordCollection}</Button>
        </div>
      )}
      {c.deliveryRequired && !c.delivery && c.deliveryProblem !== null && c.deliveryProblem !== 'ALREADY_COLLECTED' && (
        <p className="small muted" data-delivery-problem={c.deliveryProblem}>{k.deliveryProblems[c.deliveryProblem] ?? c.deliveryProblem}</p>
      )}
      {c.deliveryRequired && c.rejectedRecords > 0 && (
        <p className="small muted" data-rejected-records={c.rejectedRecords}>{fill(k.rejectedRecords, { count: String(c.rejectedRecords) })}</p>
      )}
      {pending && c.confirmProblem === null && (
        <form className="stack" data-confirm-form onSubmit={(e) => { e.preventDefault(); void review(() => proceduresApi.confirmDelivery(data.id, presented.trim())) }}>
          <p className="small muted">{k.confirmHint}</p>
          <Field label={k.confirmIdentityNumber}>
            <input maxLength={64} autoComplete="off" value={presented} onChange={(e) => setPresented(e.target.value)} />
          </Field>
          <div className="form-actions start">
            <Button type="submit" variant="primary" busy={busy} disabled={busy}>{k.confirmCollection}</Button>
          </div>
        </form>
      )}
      {pending && c.confirmProblem !== null && (
        <p className="small muted" data-confirm-problem={c.confirmProblem}>{k.deliveryProblems[c.confirmProblem] ?? c.confirmProblem}</p>
      )}
      {pending && c.rejectProblem === null && !rejecting && (
        <div className="form-actions start">
          <Button variant="ghost" onClick={() => setRejecting(true)}>{k.rejectCollection}</Button>
        </div>
      )}
      {pending && rejecting && (
        <form className="stack" data-reject-form onSubmit={(e) => { e.preventDefault(); void review(() => proceduresApi.rejectDelivery(data.id, why.trim())) }}>
          <Field label={k.rejectReason}>
            <textarea maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
          </Field>
          <div className="form-actions start">
            <Button type="submit" busy={busy} disabled={busy}>{k.rejectCollection}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>{k.cancel}</Button>
          </div>
        </form>
      )}
      {recording && (
        <DeliveryForm texts={texts} applicationId={data.id} collection={c}
          onSaved={(d) => { setRecording(false); onSaved(d) }} onCancel={() => setRecording(false)} />
      )}
    </section>
  )
}

function Delivered({ texts, lang, collection }: { texts: Texts; lang: Lang; collection: Collection }) {
  const k = texts.procedures
  const d = collection.delivery
  if (!d) return null
  return (
    <div className="small" data-delivery={d.recipientKind} data-delivery-status={d.status}>
      {d.status === 'CONFIRMED'
        ? <Badge tone="success">{k.deliveryProblems.ALREADY_COLLECTED}</Badge>
        : <Badge tone="warning">{k.deliveryProblems.AWAITING_CONFIRMATION}</Badge>}{' '}
      {fill(k.collectionRecorded, { date: new Date(d.deliveredOn).toLocaleDateString(lang), recipient: d.recipientName,
        kind: k.recipientKinds[d.recipientKind], name: d.recordedByName })}
      {d.status === 'CONFIRMED' && d.confirmedByName && (
        <>{' '}{fill(k.collectionConfirmed, { name: d.confirmedByName })}</>
      )}
      {d.recipientKind === 'REPRESENTATIVE' && (
        <div className="muted">{fill(k.collectionFor, { holder: d.holderName, authority: d.authorityReference ?? '' })}</div>
      )}
    </div>
  )
}

function DeliveryForm({ texts, applicationId, collection, onSaved, onCancel }: {
  texts: Texts; applicationId: string; collection: Collection; onSaved: (d: CaseProcedure) => void; onCancel: () => void
}) {
  const k = texts.procedures
  const kinds = k.identityKinds as Record<string, string>
  const [on, setOn] = useState(() => new Date().toISOString().slice(0, 10))
  const [holder, setHolder] = useState(collection.holders[0]?.party ?? '')
  const [who, setWho] = useState<RecipientKind>('HOLDER')
  const [name, setName] = useState('')
  const [identityKind, setIdentityKind] = useState(collection.holders[0]?.identityKind ?? 'NATIONAL_ID')
  const [identityNumber, setIdentityNumber] = useState('')
  const [authority, setAuthority] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const chooseHolder = (party: string) => {
    setHolder(party)
    if (who === 'HOLDER') setIdentityKind(collection.holders.find((h) => h.party === party)?.identityKind ?? identityKind)
  }

  const submit = async () => {
    const body: NewDelivery = { deliveredOn: on, recipientKind: who, holder, identityKind, identityNumber: identityNumber.trim() }
    if (who === 'REPRESENTATIVE') {
      body.recipientName = name.trim()
      body.authorityReference = authority.trim()
    }
    setBusy(true)
    setFailure(null)
    try {
      onSaved(await proceduresApi.recordDelivery(applicationId, body))
    } catch (e) {
      setFailure(errorMessage(texts, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" data-delivery-form onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <p className="small muted">{k.collectionHint}</p>
      {failure && <Alert tone="danger">{failure}</Alert>}
      <Field label={k.deliveredOn}>
        <input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
      </Field>
      <Field label={k.holderCollectedFor}>
        <select value={holder} onChange={(e) => chooseHolder(e.target.value)}>
          {collection.holders.map((h) => <option key={h.party} value={h.party}>{h.name}</option>)}
        </select>
      </Field>
      <Field label={k.recipientKind}>
        <select value={who} onChange={(e) => setWho(e.target.value as RecipientKind)}>
          <option value="HOLDER">{k.recipientKinds.HOLDER}</option>
          <option value="REPRESENTATIVE">{k.recipientKinds.REPRESENTATIVE}</option>
        </select>
      </Field>
      {who === 'REPRESENTATIVE' && (
        <Field label={k.recipientName}>
          <input maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <Field label={k.recipientIdentityKind}>
        <select value={identityKind} onChange={(e) => setIdentityKind(e.target.value)}>
          {Object.entries(kinds).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </Field>
      <Field label={k.recipientIdentityNumber}>
        <input maxLength={64} autoComplete="off" value={identityNumber} onChange={(e) => setIdentityNumber(e.target.value)} />
      </Field>
      {who === 'REPRESENTATIVE' && (
        <Field label={k.authorityReference}>
          <input maxLength={200} value={authority} onChange={(e) => setAuthority(e.target.value)} />
        </Field>
      )}
      <div className="form-actions start">
        <Button type="submit" disabled={busy}>{k.save}</Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>{k.cancel}</Button>
      </div>
    </form>
  )
}
