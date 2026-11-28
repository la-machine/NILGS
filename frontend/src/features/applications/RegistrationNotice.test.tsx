// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { t } from '../../shared/i18n'
import { RegistrationNotice } from './RegistrationNotice'

describe('the applicant\'s registration (ADR-042 §4)', () => {
  afterEach(() => cleanup())

  it('names the title once registered, and says it is not a land title', () => {
    render(<RegistrationNotice texts={t('en')} lang="en" registration={{ titleNumber: 'DEMO-TF-DEMO1-000007-H', registeredAt: '2026-11-14T10:00:00Z' }} />)
    expect(screen.getByText('Registered: DEMO-TF-DEMO1-000007-H')).toBeTruthy()
    expect(screen.getByText(/not a land title and not a certificate of ownership/)).toBeTruthy()
  })

  it('shows nothing before', () => {
    const { container } = render(<RegistrationNotice texts={t('fr')} lang="fr" registration={null} />)
    expect(container.textContent).toBe('')
  })
})

describe('the applicant\'s transfer (ADR-042 step 6)', () => {
  afterEach(() => cleanup())

  it('says the transfer is registered on the title the case names, and that it is not a land title', () => {
    const { container } = render(<RegistrationNotice texts={t('en')} lang="en"
      registration={{ titleNumber: 'DEMO-TF-DEMO1-000003-D', registeredAt: '2026-11-16T10:00:00Z', kind: 'TRANSFER' }} />)
    expect(screen.getByText('Transfer registered: DEMO-TF-DEMO1-000003-D')).toBeTruthy()
    expect(screen.getByText(/not a land title and not a certificate of ownership/)).toBeTruthy()
    expect(container.querySelector('[data-registration="TRANSFER"]')).toBeTruthy()
  })
})

describe('the applicant\'s notice of registration and collection (ADR-042 step 7)', () => {
  afterEach(() => cleanup())
  const registered = { titleNumber: 'DEMO-TF-DEMO1-000007-H', registeredAt: '2026-11-14T10:00:00Z', kind: 'CREATION' as const }

  it('says the notice is not issued yet, and offers nothing to download', () => {
    const { container } = render(<RegistrationNotice texts={t('en')} lang="en" applicationId="a1" registration={{ ...registered, noticeNumber: null }} />)
    expect(container.querySelector('[data-registration-notice="pending"]')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Download the notice (PDF)' })).toBeNull()
  })

  it('offers the notice to download and verify, says what it is not, and that it is ready for collection', () => {
    const { container } = render(<RegistrationNotice texts={t('en')} lang="en" applicationId="a1"
      registration={{ ...registered, noticeNumber: 'SNIGF-01ARZ3NDEKTSV4RRFFQ69G5FAV', noticeIssuedAt: '2026-11-14T10:01:00Z', collectedOn: null }} />)
    expect(screen.getByText(/DEMO notice of registration issued on .*: SNIGF-01ARZ3NDEKTSV4RRFFQ69G5FAV/)).toBeTruthy()
    expect(screen.getByText(/not a land title, not a certificate of ownership, and has no legal effect/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Download the notice (PDF)' }).getAttribute('href'))
      .toBe('/api/v1/applications/a1/registration-notice/file')
    expect(screen.getByRole('link', { name: 'Verify the notice' })).toBeTruthy()
    expect(container.querySelector('[data-collection="READY"]')).toBeTruthy()
  })

  it('says the day it was collected, never by whom', () => {
    const { container } = render(<RegistrationNotice texts={t('en')} lang="en" applicationId="a1"
      registration={{ ...registered, noticeNumber: 'SNIGF-01ARZ3NDEKTSV4RRFFQ69G5FAV', noticeIssuedAt: '2026-11-14T10:01:00Z',
        collectedOn: '2026-11-15' }} />)
    expect(container.querySelector('[data-collection="COLLECTED"]')?.textContent).toMatch(/^Collected on /)
  })
})
