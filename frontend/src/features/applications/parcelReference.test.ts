// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
import { describe, expect, it } from 'vitest'
import { isParcelReference } from './api'

describe('a parcel reference typed by the applicant', () => {
  it('is accepted when its check character is right, as the server computes it', () => {
    for (const r of ['DEMO-PCL-DLA1-2026-000078-A', 'DEMO-PCL-DLA1-2026-000020-9', 'DEMO-PCL-DLA1-2026-000033-0', 'DEMO-PCL-DLA1-2026-000145-K']) {
      expect(isParcelReference(r)).toBe(true)
    }
  })

  it('is refused when a character is mistyped or the shape is wrong', () => {
    expect(isParcelReference('DEMO-PCL-DLA1-2026-000020-B')).toBe(false)
    expect(isParcelReference('DEMO-PCL-DLA1-2026-000021-9')).toBe(false)
    expect(isParcelReference('DEMO-PCL-DLA1-2026-20-9')).toBe(false)
  })
})
