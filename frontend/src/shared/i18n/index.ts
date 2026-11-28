// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Texts of the interface in French (default) and English. Screens receive `texts` and
// never hard-code a sentence; `fill` replaces {placeholders}.
import { en } from './en'
import { fr } from './fr'
import type { Texts } from './fr'

export type { Texts }
export type Lang = 'fr' | 'en'

export function t(lang: Lang): Texts {
  return lang === 'fr' ? fr : en
}

/**
 * A text with its values: `{n}` is the value, `{n|jour|jours}` the form that agrees with it. French takes the singular
 * for 0 and 1, English for 1 only; the page's language decides (`<html lang>`, set by the application; English unset).
 */
export function fill(template: string, values: Record<string, string | number>): string {
  const french = typeof document !== 'undefined' && document.documentElement.lang === 'fr'
  return template
    .replace(/\{(\w+)\|([^|{}]*)\|([^{}]*)\}/g, (_, key: string, one: string, many: string) => {
      const n = Math.abs(Number(values[key]))
      return (french ? n < 2 : n === 1) ? one : many
    })
    .replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}
