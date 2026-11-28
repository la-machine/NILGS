// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// The declaration's problems in words (ADR-043): a person as the applicant knows them, each check's sentence, and the
// form's summary, from what the browser finds (declarationCheck.ts), else from what the server said.
import { fill } from '../../shared/i18n'
import type { Texts } from '../../shared/i18n'
import type { Declaration, Registers } from './api'
import { checkDeclaration } from './declarationCheck'

/** A person as the applicant knows them: the name they typed, else "Person 2". */
export function whoIs(texts: Texts, d: Declaration, ref: string): string {
  const i = d.persons.findIndex((p) => p.ref === ref)
  if (i < 0) return ref
  return d.persons[i].fullName.trim() || fill(texts.declaration.personLegend, { ref: String(i + 1) })
}

export function checkText(texts: Texts, code: string): string {
  return (texts.declaration.checks as Record<string, string>)[code]
    ?? (texts.parties.problems as Record<string, string>)[code] ?? code
}

export function problemText(texts: Texts, code: string, nameOf: (ref: string) => string): string {
  const at = code.indexOf(':')
  const kind = at < 0 ? code : code.slice(0, at)
  const text = checkText(texts, kind)
  return at < 0 ? text : fill(texts.declaration.problemOf, { who: nameOf(code.slice(at + 1)), text })
}

/** The declaration's problems in words, for the form's summary: what the browser finds, else what the server said. */
export function declarationProblemTexts(texts: Texts, d: Declaration, registers: Registers, server: string[]): string[] {
  const local = checkDeclaration(d, registers).problems
  return (local.length > 0 ? local : server).map((p) => problemText(texts, p, (ref) => whoIs(texts, d, ref)))
}