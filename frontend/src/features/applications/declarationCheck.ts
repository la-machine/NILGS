// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// The applicant's declaration checked in the browser, as the server checks it on submission (V35/V37
// case_declaration_problems, holder_rights_problem), so that the form says what is wrong next to the field,
// while the applicant types, and names the cause rather than its consequences: a person whose name lacks
// "DEMO" is still the applicant and an intended owner here, so the form never says "no applicant" for it.
// The server stays the authority: whatever it still refuses is shown when this check finds nothing.
import type { Declaration, DeclaredPerson, Registers } from './api'
import { ownerRole, representable } from './declaration'

/** What is wrong with one field of a person, by the field's name. */
export type PersonIssues = Partial<Record<'fullName' | 'identityNumber' | 'phone' | 'roles', string>>
/** What is wrong with one share, by the owner's ref. */
export interface DeclarationCheck {
  /** Codes in the server's vocabulary, a person's ref after a colon: what the summary lists, in order. */
  problems: string[]
  persons: Record<string, PersonIssues>
  shares: Record<string, string>
}

const PHONE = /^\+?[0-9 ]{6,20}$/

function personIssues(p: DeclaredPerson): PersonIssues {
  const out: PersonIssues = {}
  const name = p.fullName.trim()
  // A name is written as the person is called (V39); only the identity number stays visibly fictitious.
  if (name === '') out.fullName = 'NAME_REQUIRED'
  else if (name.length < 3) out.fullName = 'NAME_TOO_SHORT'
  const number = p.identityNumber.trim()
  if (number === '') out.identityNumber = 'NUMBER_REQUIRED'
  else if (!number.includes('DEMO')) out.identityNumber = 'NUMBER_NOT_DEMO'
  else if (number.length < 5) out.identityNumber = 'NUMBER_TOO_SHORT'
  const phone = p.phone?.trim() ?? ''
  if (p.roles.includes('APPLICANT') && phone === '') out.phone = 'PHONE_REQUIRED'
  else if (phone !== '' && !PHONE.test(phone)) out.phone = 'PHONE_INVALID'
  if (p.roles.length === 0) out.roles = 'ROLES_REQUIRED'
  return out
}

const integer = (v: string | number) => (/^[0-9]{1,7}$/.test(String(v).trim()) ? Number(String(v).trim()) : null)

/** The rights the shares give, as holder_rights_problem judges them; null when they hold together. */
function rightsProblem(shares: { interest: string; num: number; den: number; usufructTerm?: string | null; usufructUntil?: string | null }[]): string | null {
  if (shares.some((s) => (s.interest === 'USUFRUCT' && s.usufructTerm === 'UNTIL' && !s.usufructUntil))) return 'USUFRUCT_TERM_INVALID'
  const kinds = [...new Set(shares.map((s) => s.interest))].sort()
  const is = (...k: string[]) => kinds.length === k.length && k.every((x, i) => kinds[i] === x)
  if (is('OWNERSHIP')) return shares.length !== 1 || shares[0].num !== shares[0].den ? 'SOLE_OWNERSHIP_INVALID' : null
  if (is('CO_OWNERSHIP')) {
    if (shares.length < 2 || shares.some((s) => s.num === s.den)) return 'CO_OWNERSHIP_INVALID'
  } else if (!is('BARE_OWNERSHIP', 'USUFRUCT')) {
    return kinds.includes('USUFRUCT') || kinds.includes('BARE_OWNERSHIP') ? 'PARTIAL_DISMEMBERMENT_NOT_SUPPORTED' : 'RIGHTS_INCONSISTENT'
  }
  // Each group totals exactly one, in exact fractions.
  for (const k of kinds) {
    let num = 0n
    let den = 1n
    for (const s of shares.filter((x) => x.interest === k)) {
      num = num * BigInt(s.den) + BigInt(s.num) * den
      den *= BigInt(s.den)
    }
    if (num !== den) return 'SHARES_MUST_TOTAL_ONE'
  }
  return null
}

export function checkDeclaration(d: Declaration, registers: Registers = 'CREATION'): DeclarationCheck {
  const transfer = registers === 'TRANSFER'
  const problems: string[] = []
  const persons: Record<string, PersonIssues> = {}
  const shares: Record<string, string> = {}
  if (d.persons.length < 1 || d.persons.length > 20) return { problems: ['PERSONS_REQUIRED'], persons, shares }

  for (const p of d.persons) {
    const issues = personIssues(p)
    persons[p.ref] = issues
    for (const code of Object.values(issues)) problems.push(`${code}:${p.ref}`)
    if (transfer && p.roles.includes('TRANSFEROR') && p.roles.includes('TRANSFEREE')) problems.push(`TRANSFEROR_AND_TRANSFEREE:${p.ref}`)
  }
  const having = (role: string) => d.persons.filter((p) => p.roles.includes(role as never)).map((p) => p.ref)
  const applicants = having('APPLICANT')
  const applicant = applicants.length === 1 ? applicants[0] : null
  const owners = having(ownerRole(registers))
  const reps = having('REPRESENTATIVE')
  const coverable = new Set(d.persons.filter((p) => representable(registers).some((r) => p.roles.includes(r))).map((p) => p.ref))
  if (applicants.length === 0) problems.push('APPLICANT_REQUIRED')
  if (applicants.length > 1) problems.push('APPLICANT_ONLY_ONE')
  if (transfer) {
    if (having('TRANSFEROR').length === 0) problems.push('TRANSFEROR_REQUIRED')
    if (owners.length === 0) problems.push('TRANSFEREE_REQUIRED')
  } else if (owners.length === 0) {
    problems.push('OWNER_REQUIRED')
  }

  // Mandates: one per representative, covering someone other than themselves.
  const mandates = d.mandates.filter((m) => reps.includes(m.representative))
    .map((m) => ({ ...m, represents: m.represents.filter((r) => coverable.has(r) && r !== m.representative) }))
  const mandated = new Set(mandates.filter((m) => m.represents.length > 0).map((m) => m.representative))
  for (const r of reps) if (!mandated.has(r)) problems.push(`REPRESENTATIVE_WITHOUT_MANDATE:${r}`)
  const covered = new Set(mandates.flatMap((m) => m.represents))
  const byApplicant = applicant ? new Set(mandates.find((m) => m.representative === applicant)?.represents ?? []).size : 0

  // The capacity says whom the applicant applies for; the roles must say the same.
  if (applicant) {
    const isRep = reps.includes(applicant)
    const others = owners.filter((o) => o !== applicant).length
    const mismatch = transfer
      ? (d.capacity === 'SELF' && (!(having('TRANSFEROR').includes(applicant) || owners.includes(applicant)) || isRep))
        || (d.capacity === 'ON_BEHALF_OF_ONE' && (!isRep || byApplicant !== 1))
        || (d.capacity === 'ON_BEHALF_OF_SEVERAL' && (!isRep || byApplicant < 2))
      : (d.capacity === 'SELF' && (!owners.includes(applicant) || others > 0 || isRep))
        || (d.capacity === 'ON_BEHALF_OF_ONE' && (!isRep || others !== 1))
        || (d.capacity === 'ON_BEHALF_OF_SEVERAL' && (!isRep || others < 2))
    if (mismatch) problems.push(`${transfer ? 'TRANSFER_' : ''}CAPACITY_MISMATCH_${d.capacity}`)
  }
  if (!transfer) {
    for (const o of owners) if (o !== applicant && !covered.has(o)) problems.push(`MANDATE_MISSING:${o}`)
  }

  // Shares: every owner has an exact fraction, as the documents say; they hold together and total one.
  const valid: Parameters<typeof rightsProblem>[0] = []
  for (const o of owners) {
    const s = d.shares.find((x) => x.person === o)
    if (!s || (String(s.shareNum).trim() === '' && String(s.shareDen).trim() === '')) {
      shares[o] = 'OWNER_WITHOUT_SHARE'
      continue
    }
    const num = integer(s.shareNum)
    const den = integer(s.shareDen)
    if (num === null || den === null || num < 1 || den < 1 || num > den) {
      shares[o] = 'SHARE_NOT_A_FRACTION'
      continue
    }
    valid.push({ interest: s.interest, num, den, usufructTerm: s.usufructTerm, usufructUntil: s.usufructUntil })
  }
  for (const [ref, code] of Object.entries(shares)) problems.push(`${code}:${ref}`)
  if (owners.length > 0 && valid.length === owners.length) {
    const rights = rightsProblem(valid)
    if (rights) problems.push(rights)
  }
  return { problems, persons, shares }
}