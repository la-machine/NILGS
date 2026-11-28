// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// A form field: label, the control, a help line and the error, tied together for assistive
// technology (aria-describedby, aria-invalid). The control is the child; Field gives it the
// ids, so every input keeps its own props.
//
// The browser's own checks (required, minLength, type="email", pattern ...) are said here, next to the
// field and in the page's language, instead of the browser's bubble, which speaks the browser's language
// and vanishes: the first invalid field takes the focus, and the message goes as soon as the value is valid.
import { cloneElement, isValidElement, useId, useState } from 'react'
import type { FormEvent, ReactElement, ReactNode } from 'react'
import { fill, t } from '../i18n'

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** What the browser found wrong with a control, in the page's language. */
function validityMessage(control: Control): string {
  const v = t(document.documentElement.lang === 'en' ? 'en' : 'fr').common.validation
  const s = control.validity
  if (s.valueMissing) return control instanceof HTMLSelectElement ? v.chooseOne : v.required
  if (s.typeMismatch && control.type === 'email') return v.email
  if (s.tooShort && 'minLength' in control) return fill(v.tooShort, { n: control.minLength, current: control.value.length })
  if (s.tooLong && 'maxLength' in control) return fill(v.tooLong, { n: control.maxLength })
  if (s.rangeUnderflow && 'min' in control) return fill(v.min, { n: control.min })
  if (s.rangeOverflow && 'max' in control) return fill(v.max, { n: control.max })
  if (s.badInput || s.stepMismatch) return v.number
  return v.format
}

export function Field({ label, hint, error, required, requiredLabel, children, className }: {
  label: ReactNode; hint?: ReactNode; error?: string | null; required?: boolean; requiredLabel?: string
  children: ReactElement<Record<string, unknown>>; className?: string
}) {
  const id = useId()
  const [native, setNative] = useState<string | null>(null)
  const shown = error || native
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = shown ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const own = isValidElement(children) ? children.props : {}
  const onInvalid = (e: FormEvent<Control>) => {
    e.preventDefault()
    const control = e.currentTarget
    setNative(validityMessage(control))
    if (control.form?.querySelector(':invalid') === control) control.focus()
    ;(own.onInvalid as ((e: FormEvent<Control>) => void) | undefined)?.(e)
  }
  const onInput = (e: FormEvent<Control>) => {
    if (native && e.currentTarget.validity.valid) setNative(null)
    ;(own.onInput as ((e: FormEvent<Control>) => void) | undefined)?.(e)
  }
  const control = isValidElement(children)
    ? cloneElement(children, {
      id,
      'aria-describedby': describedBy,
      'aria-invalid': shown ? true : undefined,
      required: required ?? children.props.required,
      onInvalid,
      onInput,
    })
    : children
  return (
    <div className={['field', className ?? ''].filter(Boolean).join(' ')}>
      <label htmlFor={id} className="field-label">
        {label}
        {required && <span className="field-required" aria-hidden="true"> *</span>}
        {required && requiredLabel && <span className="visually-hidden"> ({requiredLabel})</span>}
      </label>
      {control}
      {hint && <p id={hintId} className="field-hint">{hint}</p>}
      {shown && <p id={errorId} className="field-error">{shown}</p>}
    </div>
  )
}