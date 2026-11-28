// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Phase 2, the procedures from submission to collection (Slice 4, ADR-042, ADR-043), with the run's people and the
// notary of tests/professionals.ts. Registered by flows.spec.ts in two parts, so that the objection period of the first
// case runs while the register and professional journeys do:
//   opening   procedure A (immatriculation): an applicant represents two heirs and owns nothing; the persons are
//             transcribed by one counter officer and checked by another; paid, accepted; the cadastral review, the
//             field visit, the commission's report and the publication, whose period opens;
//   closing   procedure A, once the period is over: approved, then registered as a CREATION by two conservators who
//             never handled it (the cadastral officer who did, also a conservator, may not), so a third conservator
//             proposes; the DEMO notice of registration is issued after the registration, downloaded by the applicant
//             and verified as authentic; asked for again, it stays one; revoked by the document officer, it is no longer
//             downloaded and verifies as revoked, by its file and its number; a counter officer issues a new one; a holder
//             collects in person, a second counter officer confirms by typing the identity they see (a wrong number is
//             refused); the applicant reads the day it was collected.
//             Procedure B (mutation) on the title just created: the buyer applies, the two heirs are the transferors; the
//             notary deposits the sale for the case; the third conservator verifies the title and the duty receipt, so the
//             other two register the TRANSFER while key custody withholds the issuance key (a drill run by e2e.sh): the
//             transfer stands, the notice is not issued and asking fails; custody back, the counter officer's request
//             issues one notice, however often asked; the buyer's representative collects with their own identity and
//             authority document, and a second officer confirms.
// Everything is synthetic; every name and identity number says DEMO.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Browser, Locator } from '@playwright/test'
import { OFFICE, RUN, custody, english, ready } from './support'
import type { Person } from './support'

export interface ProcedurePeople {
  applicant: Person
  /** The counter officer who transcribes the persons, accepts, publishes, records the collections and asks for notices. */
  intake: Person
  /** The second counter officer: checks the persons, confirms the collections. */
  counter: Person
  /** A cadastral officer who is also a conservator: they handle procedure A, so they never register it. */
  cadastral: Person
  secretary: Person
  reviewer: Person
  decider: Person
  /** The document officer (ADR-039). */
  documents: Person
  /** A conservator who never handles procedure A, and confirms both registrations. */
  conservator: Person
  /** The third conservator: proposes procedure A's CREATION, verifies procedure B's title (so never registers it). */
  keeper: Person
}

const ID = `${RUN}`.slice(-8)
const representative = { name: `DEMO Representative Ateba ${ID}`, number: `DEMO-ID-REP-${ID}` }
const heir = { name: `DEMO Heir Mvondo ${ID}`, number: `DEMO-ID-HEIR-A-${ID}` }
const coHeir = { name: `DEMO Heir Essomba ${ID}`, number: `DEMO-ID-HEIR-B-${ID}` }
const buyer = { name: `DEMO Buyer Nkodo ${ID}`, number: `DEMO-ID-BUYER-${ID}` }
const proxy = { name: `DEMO Proxy Ndi ${ID}`, number: `DEMO-ID-PROXY-${ID}`, authority: `DEMO-POA-${ID}` }

/** A minimal synthetic PDF, distinct for each label (stored files are fingerprinted). */
const pdf = (label: string) => Buffer.from([
  '%PDF-1.4', `% ${label} e2e ${RUN}`, '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj', '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj',
  'trailer << /Root 1 0 R >>', '%%EOF', '',
].join('\n'))
const file = (field: string, label: string) => ({ field, name: `${label}.pdf`, type: 'application/pdf', bytes: pdf(label) })
const key = () => ({ 'Idempotency-Key': `e2e-${RUN}-${Math.random().toString(36).slice(2)}` })

/** The answer of an API call, its status checked (any of {@code expected}). */
async function ok(call: Promise<{ status: number; body: any }>, ...expected: number[]): Promise<any> {
  const { status, body } = await call
  expect(expected.length ? expected : [200], JSON.stringify(body)).toContain(status)
  return body
}

/** A parcel at the office, about 33 m square, somewhere no earlier run put one. */
async function freshParcel(cadastral: Person, locality: string): Promise<string> {
  const e = 11.6 + Math.random() * 0.2
  const n = 3.95 + Math.random() * 0.2
  const geometry = { type: 'Polygon', coordinates: [[[e, n], [e + 0.0003, n], [e + 0.0003, n + 0.0003], [e, n + 0.0003], [e, n]]] }
  const created = await ok(cadastral.api('POST', '/parcels', { officeCode: OFFICE, locality, srid: 4326, geometry }, key()), 201)
  return created.reference
}

/** Pays the DEMO fee through the simulator, which calls back through the proxy; waits for it. */
async function paid(applicant: Person, id: string) {
  await ok(applicant.api('POST', `/applications/${id}/payments`, { scenario: 'SUCCEED' }, key()))
  await expect.poll(async () => (await applicant.api('GET', `/applications/${id}/payment`)).body.standing,
    { message: 'the simulator\'s callback', timeout: 60_000 }).toBe('PAID')
}

/** The persons as ADR-043 asks: one counter officer scans and transcribes, another checks each version. */
async function partiesReady(id: string, recorder: Person, checker: Person) {
  const counterFile = async (purpose: string) => {
    const files = (await ok(recorder.upload(`/procedures/${id}/parties/files`, { fields: [['purpose', purpose]],
      files: [file('file', purpose.toLowerCase())] }))).files
    return files[files.length - 1].id as string
  }
  const identityFile = await counterFile('IDENTITY_DOCUMENT')
  const ownershipFile = await counterFile('OWNERSHIP_EVIDENCE')
  const view = await ok(recorder.api('GET', `/procedures/${id}/parties`))
  for (const person of view.persons) {
    const declared = person.identities[0]
    await ok(recorder.api('POST', `/procedures/${id}/parties/persons/${person.id}/identity`, {
      fullName: declared.fullName, identityKind: declared.identityKind, identityNumber: declared.identityNumber,
      ...(declared.phone ? { phone: declared.phone } : {}), sourceFile: identityFile, supersedes: declared.id,
    }))
  }
  const statement = view.statements[0]
  await ok(recorder.api('POST', `/procedures/${id}/parties/ownership`, {
    shares: statement.shares.map((s: any) => ({ person: s.personId, interest: s.interest, shareNum: s.shareNum, shareDen: s.shareDen,
      basisFile: ownershipFile })),
    supersedes: statement.id,
  }))
  if (view.mandates.length > 0) {
    const mandateFile = await counterFile('MANDATE')
    for (const mandate of view.mandates) {
      const represents = mandate.represents.map((ref: string) => view.persons.find((p: any) => p.ref === ref).id)
      await ok(recorder.api('POST', `/procedures/${id}/parties/persons/${mandate.representativeId}/mandate`, {
        represents, scope: mandate.scope, documentFile: mandateFile, supersedes: mandate.id,
      }))
    }
  }
  // The recorder never checks their own transcription.
  const recorded = await ok(checker.api('GET', `/procedures/${id}/parties`))
  const own = await recorder.api('POST', `/procedures/${id}/parties/checks`, { targetKind: 'IDENTITY',
    targetId: recorded.persons[0].identities[0].id, outcome: 'MATCHES' })
  expect(own.status).toBe(403)
  expect(own.body.code).toBe('RECORDER_CANNOT_CHECK')
  const check = (targetKind: string, targetId: string) => ok(checker.api('POST', `/procedures/${id}/parties/checks`,
    { targetKind, targetId, outcome: 'MATCHES' }))
  for (const person of recorded.persons) await check('IDENTITY', person.identities[0].id)
  await check('OWNERSHIP', recorded.statements[0].id)
  const seen = new Set<string>()
  for (const mandate of recorded.mandates) {
    if (!seen.has(mandate.representativeId)) {
      seen.add(mandate.representativeId)
      await check('MANDATE', mandate.id)
    }
  }
  expect((await ok(checker.api('GET', `/procedures/${id}/parties`))).problems).toEqual([])
}

async function accepted(intake: Person, id: string) {
  const version = (await ok(intake.api('GET', `/cases/${id}`))).version
  await ok(intake.api('POST', `/cases/${id}/acceptance`, { expectedVersion: version }))
}

/** One stage's record, as the officer's screen sends it: the record as a JSON part, then its files. */
async function stage(who: Person, id: string, code: string, details: Record<string, unknown> = {}, files: string[] = []) {
  return ok(who.upload(`/procedures/${id}/stages/${code}`, {
    json: { record: { outcome: 'COMPLETED', finding: `Recorded for the e2e journey ${RUN}`, details } },
    files: files.map((label) => file('files', label)),
  }))
}

/** Recommended by the reviewer, approved by the decision authority citing a document they read. */
async function approved(reviewer: Person, decider: Person, id: string) {
  await ok(reviewer.api('POST', `/reviews/${id}/review-claim`, {}))
  const version = (await ok(reviewer.api('GET', `/reviews/${id}`))).version
  await ok(reviewer.api('POST', `/reviews/${id}/recommendation`, { expectedVersion: version, recommendation: 'RECOMMEND_APPROVAL',
    finding: 'The procedure is complete and nothing is contested (e2e)' }))
  await ok(decider.api('POST', `/reviews/${id}/decision-claim`, {}))
  const cited = (await ok(decider.api('GET', `/assigned-cases/${id}/documents`))).categories[0].versions[0].id
  const decisionVersion = (await ok(decider.api('GET', `/reviews/${id}`))).version
  await ok(decider.api('POST', `/reviews/${id}/decision`, { expectedVersion: decisionVersion, outcome: 'APPROVED',
    grounds: 'Occupation proven, boundaries agreed, no objection (e2e)', citedVersions: [cited] }))
}

/**
 * From "Approved, to register": the proposer proposes from the case and signs, asking for confirmation; the confirmer
 * confirms with their key. {@code mark} picks the proposal among the office's (a holder's name, or the title's number).
 */
async function registered(proposer: Person, confirmer: Person, reference: string, kind: 'CREATION' | 'TRANSFER', mark: string,
                          titleId?: string) {
  const main = await proposer.open('Land register (DEMO)')
  const entry = main.locator(`[data-case-to-register="${reference}"]`)
  await entry.getByRole('button', { name: kind === 'TRANSFER' ? 'Propose the TRANSFER' : 'Propose the CREATION' }).click()
  const form = entry.locator(`[data-case-creation-form="${kind}"]`)
  await form.getByRole('textbox').fill(`Approved case ${reference}, procedure complete (e2e, synthetic)`)
  await form.getByRole('button', { name: 'Propose', exact: true }).click()
  await expect(entry.getByText('Proposed, waiting for a signature')).toBeVisible()
  // A TRANSFER is signed on its title's page, which lists that title's proposals only; the office's list pages through
  // every open proposal, oldest first.
  const signing = async (who: Person) => {
    if (!titleId) return who.open('Land register (DEMO)')
    await who.home()
    await who.page.goto(`/#/register/titles/${titleId}`)
    await expect(who.page.locator('[data-title-page]')).toBeVisible()
    return who.page.locator('main')
  }
  const own = titleId ? await signing(proposer) : main
  const proposal = own.locator(`[data-inscription][data-kind="${kind}"][data-status="PROPOSED"]`).filter({ hasText: mark })
  await proposal.getByRole('button', { name: 'Sign and ask for confirmation' }).click()
  await proposer.respond(true)
  await expect(own.locator(`[data-inscription][data-kind="${kind}"][data-status="CONFIRMATION_PENDING"]`).filter({ hasText: mark }))
    .toBeVisible()

  const register = await signing(confirmer)
  const pending = register.locator(`[data-inscription][data-kind="${kind}"][data-status="CONFIRMATION_PENDING"]`).filter({ hasText: mark })
  await pending.getByRole('button', { name: 'Confirm with my security key' }).click()
  await confirmer.respond(true)
  await expect(register.locator('[data-inscription]').filter({ hasText: mark })).toHaveCount(0)
}

/** The case on the staff's screen, its procedure panel's collection section. */
async function collectionOf(who: Person, id: string): Promise<Locator> {
  await ready(who)
  await who.page.goto(`/#/cases/${id}`)
  const section = who.page.locator('section[data-collection]')
  await expect(section).toBeVisible()
  return section
}

/** Anyone, signed out, on the public verification page: by number, then by file. */
async function verifiedBy(browser: Browser, number: string, bytes: Buffer, byNumber: string, byFile: string) {
  const visitor = await browser.newContext()
  try {
    const v = await visitor.newPage()
    await v.goto(`/#/verify/${number}`)
    await english(v)
    await expect(v.getByRole('heading', { level: 1, name: 'Verify an SNIGF document' })).toBeVisible()
    await expect(v.getByText(byNumber).first()).toBeVisible()
    await v.getByLabel(/^PDF file/).setInputFiles({ name: 'notice.pdf', mimeType: 'application/pdf', buffer: bytes })
    await v.getByRole('button', { name: 'Verify the file' }).click()
    await expect(v.getByText(byFile).first()).toBeVisible()
    // What the public learns never names the case, the title or a holder.
    await expect(v.getByText(heir.name)).toHaveCount(0)
  } finally {
    await visitor.close()
  }
}

/** The applicant's notice: its number, and the exact PDF downloaded. */
async function applicantsNotice(applicant: Person, id: string): Promise<{ number: string; bytes: Buffer }> {
  await ready(applicant)
  await applicant.page.goto(`/#/applications/${id}`)
  const notice = applicant.page.locator('[data-registration-notice^="SNIGF-"]')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('The notice of registration is not a land title, not a certificate of ownership, and has no legal effect.')
  const number = (await notice.getAttribute('data-registration-notice')) ?? ''
  expect(number).toMatch(/^SNIGF-[0-9A-HJKMNP-TV-Z]{26}$/)
  const [download] = await Promise.all([applicant.page.waitForEvent('download'),
    notice.getByRole('link', { name: 'Download the notice (PDF)' }).click()])
  expect(download.suggestedFilename()).toBe(`snigf-demo-registration-notice-${number}.pdf`)
  const bytes = readFileSync(await download.path())
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  return { number, bytes }
}

export function procedureJourneys(browser: () => Browser, people: () => ProcedurePeople, notary: () => Person) {
  let p: ProcedurePeople
  let caseA = ''
  let referenceA = ''
  let parcelA = ''
  let titleA = ''
  let caseB = ''
  let referenceB = ''
  let titleIdA = ''

  const opening = () => {
    test('procedure A: a representative of two heirs applies; two counter officers take the persons; the stages up to the publication', async () => {
      test.setTimeout(300_000)
      p = people()
      for (const who of [p.applicant, p.intake, p.counter, p.cadastral, p.secretary]) await ready(who)
      parcelA = await freshParcel(p.cadastral, `Nkolbisson e2e ${ID}`)

      const draft = await ok(p.applicant.api('POST', '/applications', { typeCode: 'DEMO_IMMATRICULATION', data: {} }, key()), 200, 201)
      caseA = draft.id
      await ok(p.applicant.api('PUT', `/applications/${caseA}`, { expectedVersion: 0, parcelReference: parcelA,
        data: { applicantCapacity: 'OCCUPANT', landUse: 'AGRICULTURAL', occupiedSince: '2009', statement: `Farmed by the family since 2009, e2e ${RUN} (synthetic)` },
        declaration: {
          capacity: 'ON_BEHALF_OF_SEVERAL',
          persons: [
            { ref: 'p1', kind: 'NATURAL_PERSON', roles: ['APPLICANT', 'REPRESENTATIVE'], fullName: representative.name, identityKind: 'NATIONAL_ID',
              identityNumber: representative.number, phone: '+237 690000001' },
            { ref: 'p2', kind: 'NATURAL_PERSON', roles: ['INTENDED_OWNER'], fullName: heir.name, identityKind: 'NATIONAL_ID', identityNumber: heir.number },
            { ref: 'p3', kind: 'NATURAL_PERSON', roles: ['INTENDED_OWNER'], fullName: coHeir.name, identityKind: 'NATIONAL_ID', identityNumber: coHeir.number },
          ],
          shares: [{ person: 'p2', interest: 'CO_OWNERSHIP', shareNum: 2, shareDen: 3 }, { person: 'p3', interest: 'CO_OWNERSHIP', shareNum: 1, shareDen: 3 }],
          mandates: [{ representative: 'p1', represents: ['p2', 'p3'], scope: 'APPLY' }],
        } }))
      for (const category of ['DEMO_IDENTITY', 'DEMO_DEVELOPMENT_EVIDENCE', 'DEMO_SITE_PLAN']) {
        await ok(p.applicant.upload(`/applications/${caseA}/documents/${category}`, { files: [file('file', category.toLowerCase())] }, key()), 201)
      }
      await ok(p.applicant.api('POST', `/applications/${caseA}/submission`, { expectedVersion: 1 }, key()))
      referenceA = (await ok(p.applicant.api('GET', `/applications/${caseA}`))).reference
      expect(referenceA).toMatch(/^DEMO-APP-/)
      await paid(p.applicant, caseA)
      await partiesReady(caseA, p.intake, p.counter)
      await accepted(p.intake, caseA)

      // The stages: the cadastral officer reviews and visits; the secretary, who did not visit, records the report; the
      // counter officer publishes, which opens the objection period.
      const today = new Date().toISOString().slice(0, 10)
      await stage(p.cadastral, caseA, 'CADASTRAL_REVIEW')
      await stage(p.cadastral, caseA, 'FIELD_VISIT', { visitedOn: today, members: [{ name: 'DEMO Chief Mballa', capacity: 'Village chief' }] })
      await stage(p.secretary, caseA, 'COMMISSION_REPORT', { reportReference: `PV-DEMO-${ID}`, reportDate: today,
        signatories: [{ name: 'DEMO Chair Owona', capacity: 'Commission chair' }] }, ['commission-report'])
      await stage(p.intake, caseA, 'PUBLICATION')
      const publication = (await ok(p.intake.api('GET', `/procedures/${caseA}`))).stages.find((s: any) => s.code === 'PUBLICATION')
      expect(publication.status).toBe('IN_PROGRESS')
    })
  }

  const closing = () => {
    test('procedure A: approved once the period is over, registered by two conservators who never handled it, the third proposing', async () => {
      test.setTimeout(600_000)
      for (const who of [p.intake, p.reviewer, p.decider, p.cadastral, p.keeper, p.conservator]) await ready(who)
      await expect.poll(async () => (await ok(p.intake.api('GET', `/procedures/${caseA}`))).stages
        .find((s: any) => s.code === 'PUBLICATION').status, { message: 'the objection period ends', timeout: 420_000, intervals: [10_000] })
        .toBe('COMPLETED')
      await approved(p.reviewer, p.decider, caseA)

      // The cadastral officer handled the case: a conservator too, they may not propose its title.
      const theirs = (await ok(p.cadastral.api('GET', '/register/case-queue'))).find((c: any) => c.reference === referenceA)
      expect(theirs.mayPropose).toBe(false)
      const refused = await p.cadastral.api('POST', `/register/cases/${caseA}/creation`, { reason: 'Trying as the case\'s cadastral officer' }, key())
      expect(refused.status).toBe(403)
      expect(refused.body.code).toBe('CASE_HANDLER_CANNOT_REGISTER')

      await registered(p.keeper, p.conservator, referenceA, 'CREATION', heir.name)
      const mine = await ok(p.applicant.api('GET', `/applications/${caseA}`))
      expect(mine.state).toBe('APPROVED')
      titleA = mine.registration.titleNumber
      expect(titleA).toMatch(/^DEMO-TF-/)
    })

    test('procedure A: the notice is issued once, verifies; revoked, it is no longer served and verifies as revoked; a new one is issued', async () => {
      test.setTimeout(300_000)
      const first = await applicantsNotice(p.applicant, caseA)
      await verifiedBy(browser(), first.number, first.bytes, 'Document on record', 'Authentic document')
      // Asked for again, by the counter officer: the same notice.
      for (let i = 0; i < 2; i++) {
        expect((await ok(p.intake.api('POST', `/cases/${caseA}/registration-notice`, {}))).number).toBe(first.number)
      }

      // The document officer revokes it.
      await ready(p.documents)
      const officer = await p.documents.open('Issued documents')
      const lookup = officer.locator('form').filter({ has: p.documents.page.getByRole('button', { name: 'Look up' }) })
      await lookup.getByLabel(/^Document number/).fill(first.number)
      await lookup.getByRole('button', { name: 'Look up' }).click()
      const found = officer.locator(`[data-document="${first.number}"]`)
      await expect(found).toContainText('Notice of registration (DEMO)')
      await found.getByRole('button', { name: 'Revoke' }).click()
      await p.documents.respond('Printed before the holders were checked again (e2e, synthetic)')
      await expect(officer.locator(`[data-document="${first.number}"][data-status="REVOKED"]`)).toBeVisible()

      // Never valid again: not offered, not served, revoked by its file and its number; nothing handed over.
      await p.applicant.page.reload()
      await expect(p.applicant.page.locator('[data-registration-notice="pending"]')).toBeVisible()
      const stale = await p.applicant.api('GET', `/applications/${caseA}/registration-notice/file`)
      expect(stale.status).toBe(409)
      expect(stale.body.code).toBe('DOCUMENT_NOT_VALID')
      await verifiedBy(browser(), first.number, first.bytes, 'Document revoked', 'Document revoked')
      const panel = await collectionOf(p.intake, caseA)
      await expect(panel.locator('[data-notice-revoked]')).toBeVisible()
      await expect(panel.getByRole('link', { name: 'Download the notice' })).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Record the collection' })).toHaveCount(0)

      // A counter officer issues a new notice; the applicant downloads it, and it verifies.
      await panel.getByRole('button', { name: 'Issue a new notice' }).click()
      await expect(panel).not.toHaveAttribute('data-notice', first.number)
      await expect(panel.locator('[data-notice-revoked]')).toHaveCount(0)
      const renewed = await applicantsNotice(p.applicant, caseA)
      expect(renewed.number).not.toBe(first.number)
      expect((await ok(p.intake.api('POST', `/cases/${caseA}/registration-notice`, {}))).number).toBe(renewed.number)
      await verifiedBy(browser(), renewed.number, renewed.bytes, 'Document on record', 'Authentic document')
    })

    test('procedure A: a holder collects in person; a second counter officer confirms, typing the identity they see', async () => {
      test.setTimeout(240_000)
      const desk = await collectionOf(p.intake, caseA)
      await expect(desk.getByText('Ready for collection')).toBeVisible()
      await desk.getByRole('button', { name: 'Record the collection' }).click()
      const form = desk.locator('[data-delivery-form]')
      await form.getByLabel('Holder').selectOption({ label: heir.name })
      await expect(form.getByLabel('Identity presented', { exact: true })).toHaveValue('NATIONAL_ID')
      await form.getByLabel('Number of the identity presented').fill(coHeir.number)
      await form.getByRole('button', { name: 'Save the record' }).click()
      await expect(form.getByText('The identity presented is not the one the register holds for this holder.')).toBeVisible()
      await form.getByLabel('Number of the identity presented').fill(heir.number)
      await form.getByRole('button', { name: 'Save the record' }).click()
      await expect(desk.locator('[data-delivery-status="PENDING"]')).toBeVisible()
      await expect(desk.getByText('You recorded this collection: another officer confirms it.')).toBeVisible()
      await expect(desk.locator('[data-confirm-form]')).toHaveCount(0)
      await expect(desk).not.toContainText(heir.number)
      // Recorded is not yet collected.
      expect((await ok(p.applicant.api('GET', `/applications/${caseA}`))).registration.collectedOn).toBeNull()

      const witness = await collectionOf(p.counter, caseA)
      await expect(witness).not.toContainText(heir.number)
      const confirm = witness.locator('[data-confirm-form]')
      await confirm.getByLabel('Number of the identity you see').fill(coHeir.number)
      await confirm.getByRole('button', { name: 'Confirm the collection' }).click()
      await expect(witness.getByText('This number is not the one recorded: check the identity presented, or reject the record.')).toBeVisible()
      await confirm.getByLabel('Number of the identity you see').fill(` ${heir.number.toLowerCase()} `)
      await confirm.getByRole('button', { name: 'Confirm the collection' }).click()
      await expect(witness.locator('[data-delivery-status="CONFIRMED"]')).toContainText(`Confirmed by Test counter.`)
      await expect(witness.getByRole('button', { name: 'Reject this record' })).toHaveCount(0)

      await p.applicant.page.reload()
      await expect(p.applicant.page.locator('[data-collection="COLLECTED"]')).toContainText(/^Collected on /)
    })

    test('procedure B: the buyer applies on the new title, the heirs transfer; the notary deposits for the case; the third conservator verifies', async () => {
      test.setTimeout(300_000)
      for (const who of [p.applicant, p.intake, p.counter, p.keeper, p.reviewer, p.decider]) await ready(who)
      await ready(notary())
      caseB = (await ok(p.applicant.api('POST', '/applications', { typeCode: 'DEMO_MUTATION', data: {} }, key()), 200, 201)).id
      await ok(p.applicant.api('PUT', `/applications/${caseB}`, { expectedVersion: 0, parcelReference: parcelA,
        data: { titleNumber: titleA, statement: `A sale received by the run's notary, e2e ${RUN} (synthetic)` },
        declaration: {
          capacity: 'SELF',
          persons: [
            { ref: 'p1', kind: 'NATURAL_PERSON', roles: ['APPLICANT', 'TRANSFEREE'], fullName: buyer.name, identityKind: 'NATIONAL_ID',
              identityNumber: buyer.number, phone: '+237 690000601' },
            { ref: 'p2', kind: 'NATURAL_PERSON', roles: ['TRANSFEROR'], fullName: heir.name, identityKind: 'NATIONAL_ID', identityNumber: heir.number },
            { ref: 'p3', kind: 'NATURAL_PERSON', roles: ['TRANSFEROR'], fullName: coHeir.name, identityKind: 'NATIONAL_ID', identityNumber: coHeir.number },
          ],
          shares: [{ person: 'p1', interest: 'OWNERSHIP', shareNum: 1, shareDen: 1 }],
        } }))
      await ok(p.applicant.upload(`/applications/${caseB}/documents/DEMO_IDENTITY`, { files: [file('file', 'buyer-identity')] }, key()), 201)
      await ok(p.applicant.api('POST', `/applications/${caseB}/submission`, { expectedVersion: 1 }, key()))
      referenceB = (await ok(p.applicant.api('GET', `/applications/${caseB}`))).reference
      await paid(p.applicant, caseB)
      await partiesReady(caseB, p.intake, p.counter)
      await accepted(p.intake, caseB)

      // The notary deposits the sale with the deed and the duty receipt, naming the case.
      const title = await ok(notary().api('GET', `/professional/titles?number=${encodeURIComponent(titleA)}`))
      expect(title.acceptsDeposit).toBe(true)
      titleIdA = title.id
      await ok(notary().upload('/professional/deposits', {
        fields: [['titleId', title.id], ['kind', 'SALE'], ['depositorKind', 'NATURAL_PERSON'], ['depositorName', buyer.name],
          ['depositorIdentityKind', 'NATIONAL_ID'], ['depositorIdentityNumber', buyer.number], ['caseReference', referenceB],
          ['categories', 'DEED'], ['categories', 'TAX_OR_DUTY']],
        files: [file('files', 'deed'), file('files', 'duty-receipt')],
      }, key()), 201)

      // The third conservator verifies the title against the transferors and the duty receipt (D45, D24).
      const deposit = (await ok(p.keeper.api('GET', `/procedures/${caseB}`))).caseDeposit
      const receipt = deposit.receipts.find((r: any) => r.name === 'duty-receipt.pdf') ?? deposit.receipts[0]
      await stage(p.keeper, caseB, 'TITLE_VERIFICATION')
      await stage(p.keeper, caseB, 'DUTIES_EVIDENCE', { receiptDocument: receipt.id, receiptReference: `DEMO-QUITTANCE-${ID}` })
      await approved(p.reviewer, p.decider, caseB)
      const refused = await p.keeper.api('POST', `/register/cases/${caseB}/transfer`, { reason: 'Trying as the conservator who verified it' }, key())
      expect(refused.status).toBe(403)
      expect(refused.body.code).toBe('CASE_HANDLER_CANNOT_REGISTER')
    })

    test('procedure B: registered while key custody withholds the issuance key; the notice follows once custody is back, once', async () => {
      test.setTimeout(420_000)
      for (const who of [p.cadastral, p.conservator, p.intake, p.applicant]) await ready(who)
      await custody('withheld')
      try {
        await registered(p.cadastral, p.conservator, referenceB, 'TRANSFER', titleA, titleIdA)
        const mine = await ok(p.applicant.api('GET', `/applications/${caseB}`))
        expect(mine.registration.kind).toBe('TRANSFER')
        expect(mine.registration.titleNumber).toBe(titleA)
        expect(mine.registration.noticeNumber).toBeNull()
        await p.applicant.page.goto(`/#/applications/${caseB}`)
        await expect(p.applicant.page.locator('[data-registration="TRANSFER"]')).toBeVisible()
        await expect(p.applicant.page.locator('[data-registration-notice="pending"]')).toBeVisible()

        const desk = await collectionOf(p.intake, caseB)
        await expect(desk.locator('[data-notice-missing]')).toBeVisible()
        await desk.getByRole('button', { name: 'Issue the notice' }).click()
        await expect(desk.getByText('The document cannot be signed at the moment. Try again in a moment.')).toBeVisible()
        expect((await p.intake.api('POST', `/cases/${caseB}/registration-notice`, {})).status).toBe(503)
      } finally {
        await custody('restored')
      }
      const desk = await collectionOf(p.intake, caseB)
      await desk.getByRole('button', { name: 'Issue the notice' }).click()
      await expect(desk.locator('[data-notice-line]')).toContainText(/DEMO notice of registration SNIGF-/)
      const number = await desk.getAttribute('data-notice')
      for (let i = 0; i < 2; i++) {
        expect((await ok(p.intake.api('POST', `/cases/${caseB}/registration-notice`, {}))).number).toBe(number)
      }
      expect((await applicantsNotice(p.applicant, caseB)).number).toBe(number)
    })

    test('procedure B: the buyer\'s representative collects with their own identity and authority; a second officer confirms', async () => {
      test.setTimeout(240_000)
      const desk = await collectionOf(p.intake, caseB)
      await desk.getByRole('button', { name: 'Record the collection' }).click()
      const form = desk.locator('[data-delivery-form]')
      await form.getByLabel('Holder').selectOption({ label: buyer.name })
      await form.getByLabel('Who collects').selectOption('REPRESENTATIVE')
      await form.getByLabel("The representative's name").fill(proxy.name)
      await form.getByLabel('Identity presented', { exact: true }).selectOption('NATIONAL_ID')
      await form.getByLabel('Number of the identity presented').fill(proxy.number)
      await form.getByLabel('Reference of the authority document').fill(proxy.authority)
      await form.getByRole('button', { name: 'Save the record' }).click()
      await expect(desk.locator('[data-delivery-status="PENDING"]')).toContainText(proxy.name)

      const witness = await collectionOf(p.counter, caseB)
      await expect(witness).not.toContainText(proxy.number)
      const confirm = witness.locator('[data-confirm-form]')
      await confirm.getByLabel('Number of the identity you see').fill(proxy.number)
      await confirm.getByRole('button', { name: 'Confirm the collection' }).click()
      const done = witness.locator('[data-delivery-status="CONFIRMED"]')
      await expect(done).toContainText(`For ${buyer.name}, authority ${proxy.authority}.`)
      await expect(done).toContainText('Confirmed by Test counter.')

      // From the dashboard: the applicant's window is still on this case, which a same-address visit would not read again.
      await ready(p.applicant)
      await p.applicant.page.goto(`/#/applications/${caseB}`)
      await expect(p.applicant.page.locator('[data-collection="COLLECTED"]')).toContainText(/^Collected on /)
      const mine = await ok(p.applicant.api('GET', `/applications/${caseB}`))
      expect(JSON.stringify(mine)).not.toContain(proxy.number)
      expect(JSON.stringify(mine)).not.toContain('Test counter')
    })
  }

  return { opening, closing }
}
