// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// "Registered: DEMO-TF-…" (ADR-042 §4): the title an approved case was registered under in the DEMO register, and when;
// for a transfer (step 6), "Transfer registered" on the title the case named. A case is not a title, and this is not a
// title document or a certificate: it says so. Then (step 7, §6) the applicant's statuses, read from the records: the DEMO
// notice of registration once issued, with its PDF and where to verify it, "ready for collection", and the day it was
// collected. Nothing before registration; never the holders, who collected, or the officer.
import { fill } from '../../shared/i18n'
import type { Lang, Texts } from '../../shared/i18n'
import { href } from '../../shared/router/router'
import { Alert } from '../../shared/ui/Feedback'
import { issuanceApi } from '../issuance'
import type { Registration } from './api'

export function RegistrationNotice({ texts, lang, registration, applicationId }: {
  texts: Texts; lang: Lang; registration: Registration | null | undefined; applicationId?: string
}) {
  if (!registration) return null
  const a = texts.applications
  const transfer = registration.kind === 'TRANSFER'
  const day = (iso: string) => new Date(iso).toLocaleDateString(lang)
  const notice = registration.noticeNumber ?? null
  return (
    <Alert tone="success" title={fill(transfer ? a.transferRegisteredTitle : a.registeredTitle, { number: registration.titleNumber })}>
      <span data-registration={transfer ? 'TRANSFER' : 'CREATION'}>
        {fill(transfer ? a.transferRegisteredText : a.registeredText, { date: day(registration.registeredAt) })}
      </span>
      {notice
        ? (
          <div data-registration-notice={notice}>
            <div>{fill(a.noticeIssued, { date: day(registration.noticeIssuedAt ?? registration.registeredAt), number: notice })}</div>
            <div className="small">{a.noticeWarning}</div>
            {applicationId && (
              <div className="form-actions start">
                <a className="btn btn-primary" href={issuanceApi.noticeFileUrl(applicationId)}
                  download={`snigf-demo-registration-notice-${notice}.pdf`}>{a.noticeDownload}</a>
                <a className="btn btn-secondary" href={href(['verify', notice])}>{a.noticeVerify}</a>
              </div>
            )}
            <div data-collection={registration.collectedOn ? 'COLLECTED' : 'READY'}>
              {registration.collectedOn ? fill(a.collectedOn, { date: day(registration.collectedOn) }) : a.readyForCollection}
            </div>
          </div>
        )
        : <div className="small" data-registration-notice="pending">{a.noticePending}</div>}
    </Alert>
  )
}
