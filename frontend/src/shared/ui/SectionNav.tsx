// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// A long page's sections, at its top: each one a button that brings its section into view. Buttons, not links: the
// address's fragment is the router's (#/cases/...), so an in-page anchor would be read as a route.
export interface SectionLink { id: string; label: string }

export function SectionNav({ label, sections }: { label: string; sections: SectionLink[] }) {
  if (sections.length < 2) return null
  const go = (id: string) => {
    const target = document.getElementById(id)
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    target?.focus?.({ preventScroll: true })
  }
  return (
    <nav className="section-nav" aria-label={label}>
      {sections.map((s) => (
        <button key={s.id} type="button" className="section-nav-link" onClick={() => go(s.id)}>{s.label}</button>
      ))}
    </nav>
  )
}