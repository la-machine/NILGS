// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Choosing a file, in the page's language. The browser's own control says "Choose File / No file chosen" in the
// browser's language, whatever the page's; here a button opens the same chooser and the names chosen are shown next to
// it. The real <input type="file"> stays underneath, with the id, label and attributes Field gives it, so that a label,
// a form and assistive technology work with it as with any input.
import { useRef, useState } from 'react'
import type { ChangeEvent, InputHTMLAttributes } from 'react'
import { fill, t } from '../i18n'
import { Button } from './Button'

export function FileInput({ onChange, multiple, disabled, className, ...input }: InputHTMLAttributes<HTMLInputElement>) {
  const ref = useRef<HTMLInputElement>(null)
  const [names, setNames] = useState<string[]>([])
  const k = t(document.documentElement.lang === 'en' ? 'en' : 'fr').common.file
  const changed = (e: ChangeEvent<HTMLInputElement>) => {
    setNames(Array.from(e.target.files ?? []).map((f) => f.name))
    onChange?.(e)
  }
  const chosen = names.length === 0 ? k.none : names.length === 1 ? names[0] : fill(k.several, { n: names.length })
  return (
    <div className={['file-chooser', className ?? ''].filter(Boolean).join(' ')}>
      <input ref={ref} type="file" className="visually-hidden" tabIndex={-1} multiple={multiple} disabled={disabled} onChange={changed} {...input} />
      <Button size="sm" icon="upload" disabled={disabled} onClick={() => ref.current?.click()}>
        {multiple ? k.chooseSeveral : names.length > 0 ? k.chooseAnother : k.choose}
      </Button>
      <span className={names.length > 0 ? 'file-chooser-names' : 'file-chooser-names muted'} title={names.join(', ')}>{chosen}</span>
    </div>
  )
}