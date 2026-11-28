// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
// Shared helpers: this run's accounts, a person with their own browser context and
// virtual security key (Chrome DevTools WebAuthn domain), sign-in through the real screens,
// and API calls made from the page exactly as the interface makes them (cookies, CSRF).
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, CDPSession, Locator, Page } from '@playwright/test'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set (run infra/scripts/e2e.sh)`)
  return value
}

export const RUN = required('E2E_RUN_ID')
export const OFFICE = required('E2E_OFFICE')
export const STATE_FILE = `/out/state-${RUN}.json`

/**
 * The accounts of a run; e2e.sh promotes the staff ones between the two phases. The last three serve the procedures
 * (tests/procedures.ts, ADR-042): a third conservator, a second counter officer and the commission's secretary.
 */
export const PEOPLE = ['applicant', 'admin1', 'admin2', 'officer', 'auditor', 'supervisor', 'surveyor', 'intake', 'reviewer', 'decider',
  'keeper', 'counter', 'secretary'] as const
/** The notary of the run requests their account on the public form (tests/professionals.ts), not here. */
export type Who = (typeof PEOPLE)[number] | 'notary'

export const email = (who: Who) => `e2e-${RUN}-${who}@demo.invalid`
export const displayName = (who: Who) => `Test ${who}`

export function password(): string {
  return JSON.parse(readFileSync(STATE_FILE, 'utf8')).password
}

/** The interface starts in French and remembers the choice; the tests read the English texts. */
export async function english(page: Page) {
  const toEnglish = page.getByRole('button', { name: 'English', exact: true })
  const toFrench = page.getByRole('button', { name: 'Français', exact: true })
  await expect(toEnglish.or(toFrench).first()).toBeVisible()
  if (await toEnglish.isVisible()) await toEnglish.click()
  await expect(toFrench.first()).toBeVisible()
}

/**
 * A run attempts more than SNIGF_RATE_LOGIN_PER_MINUTE logins, key proofs and recovery codes from one
 * address, and a fast machine gets there before the bucket refills (CI did, at the notary's sign-in).
 * A 429 waits as the server's Retry-After says, then tries once more; a second 429 fails the test.
 * The limit stays as configured; each wait is printed and noted in the report. No test expects a 429.
 */
async function throttled<T extends { status: number; retryAfter: string | null }>(who: Who, what: string, send: () => Promise<T>): Promise<T> {
  const first = await send()
  if (first.status !== 429) return first
  const seconds = Number(first.retryAfter ?? '60')
  const note = `${who}, ${what}: waited ${seconds} s (Retry-After)`
  test.info().annotations.push({ type: 'throttled', description: note })
  console.log(`throttled: ${note}`)
  await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000))
  const second = await send()
  expect(second.status, `${what} still throttled after waiting for Retry-After`).not.toBe(429)
  return second
}

/**
 * The journey tour (E2E_TOUR=1, for UX review): every screen each person reaches during the journeys, as they reach it,
 * at most three times per person and screen (ids folded), in /out/tour/journey/<n>-<who>-<screen>.png. It only looks:
 * a capture that fails (the page closed, a navigation under way) is skipped, never a test failure.
 */
let journeyShots = 0
function journeyTour(who: Who, page: Page) {
  const seen = new Map<string, number>()
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    const hash = new URL(frame.url()).hash || '#/'
    const screen = hash.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, 'id').replace(/DEMO-[A-Z]+-[A-Z0-9-]+/g, 'ref')
      .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'
    const n = (seen.get(screen) ?? 0) + 1
    seen.set(screen, n)
    if (n > 3) return
    setTimeout(() => {
      const at = String(++journeyShots).padStart(3, '0')
      page.screenshot({ path: `/out/tour/journey/${at}-${who}-${screen}-${n}.png`, fullPage: true }).catch(() => undefined)
    }, 1500)
  })
}

/** The signed-in shell's mark: the dashboard greets the person. */
export const SIGNED_IN = /^Welcome, /

export class Person {
  private authenticator = ''
  /** The recovery codes shown at the last enrolment, as a person would write them down. */
  recoveryCodes: string[] = []

  private constructor(readonly who: Who, readonly context: BrowserContext, readonly page: Page,
                      private readonly cdp: CDPSession) {
  }

  static async open(browser: Browser, who: Who): Promise<Person> {
    const context = await browser.newContext()
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('WebAuthn.enable', { enableUI: false })
    const person = new Person(who, context, page, cdp)
    person.authenticator = await person.addAuthenticator()
    if (process.env.E2E_TOUR === '1') journeyTour(who, page)
    return person
  }

  /** A virtual roaming key that verifies the user, as the server requires. */
  private async addAuthenticator(): Promise<string> {
    const { authenticatorId } = await this.cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true,
        isUserVerified: true, automaticPresenceSimulation: true,
      },
    })
    return authenticatorId
  }

  /** The second key of the enrolment: a different authenticator, as a real officer would use. */
  private async replaceAuthenticator() {
    await this.cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: this.authenticator })
    this.authenticator = await this.addAuthenticator()
  }

  /** Every registered key is lost: the browser now holds only a new, unregistered key. */
  async loseKeys() {
    await this.replaceAuthenticator()
  }

  async home() {
    await this.page.goto('/')
    await english(this.page)
  }

  heading(name: string | RegExp): Locator {
    return this.page.getByRole('heading', { name, exact: typeof name === 'string' })
  }

  /** Opens a place from the sidebar and waits for its page; returns the page's content. */
  async open(place: string, title: string = place): Promise<Locator> {
    const link = this.page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link', { name: place, exact: true })
    if (!(await link.isVisible())) await this.home()
    await link.click()
    await expect(this.page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    return this.page.locator('main')
  }

  /** The first factor only; returns the screen the server sends next. */
  async enterPassword(): Promise<'enrol' | 'verify' | 'session'> {
    await this.home()
    await this.submitPassword()
    const enrol = this.heading('Register your security keys')
    const verify = this.heading('Second factor')
    const session = this.heading(SIGNED_IN)
    await expect(enrol.or(verify).or(session)).toBeVisible()
    if (await enrol.isVisible()) return 'enrol'
    return (await verify.isVisible()) ? 'verify' : 'session'
  }

  private async submitPassword() {
    const page = this.page
    await throttled(this.who, 'POST /auth/login', async () => {
      await page.getByLabel('E-mail address').fill(email(this.who))
      await page.getByLabel('Password').fill(password())
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST')
      await page.getByRole('button', { name: 'Sign in' }).click()
      const response = await answer
      return { status: response.status(), retryAfter: response.headers()['retry-after'] ?? null }
    })
  }

  /** Enrolment: two different keys, then the ten recovery codes, kept by the person. */
  async enrolTwoKeys() {
    const page = this.page
    await page.getByLabel('Name of this authenticator').fill('First key')
    await page.getByRole('button', { name: 'Register this authenticator' }).click()
    await expect(page.getByText('1 of 2 registered.')).toBeVisible()
    await this.replaceAuthenticator()
    await page.getByLabel('Name of this authenticator').fill('Second key')
    await page.getByRole('button', { name: 'Register this authenticator' }).click()
    await expect(this.heading('Your recovery codes')).toBeVisible()
    await expect(page.locator('ol.codes li')).toHaveCount(10)
    this.recoveryCodes = (await page.locator('ol.codes li').allInnerTexts()).map((code) => code.trim())
    await page.getByLabel('I have stored these codes safely').check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(this.heading(SIGNED_IN)).toBeVisible()
  }

  /** Signs in through the screens: password, then enrolment of two keys or proof of one. */
  async signIn() {
    const next = await this.enterPassword()
    if (next === 'enrol') {
      await this.enrolTwoKeys()
    } else if (next === 'verify') {
      await this.page.getByRole('button', { name: 'Use my security key' }).click()
    }
    await expect(this.heading(SIGNED_IN)).toBeVisible()
  }

  async signOut() {
    const menu = this.page.locator('.user-menu-button')
    if (await menu.isVisible()) await menu.click()
    await this.page.getByRole('button', { name: 'Sign out' }).first().click()
    await expect(this.page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  }

  /**
   * A multipart call from the page, as the interface sends a form with files: text fields (repeated names allowed), JSON
   * parts and files, with the session cookie and the CSRF header.
   */
  async upload(path: string, parts: { fields?: [string, string][]; json?: Record<string, unknown>; files?: { field: string; name: string; type: string; bytes: Buffer }[] },
               extra: Record<string, string> = {}): Promise<{ status: number; body: any }> {
    const payload = {
      fields: parts.fields ?? [],
      json: Object.entries(parts.json ?? {}).map(([name, value]) => [name, JSON.stringify(value)]),
      files: (parts.files ?? []).map((f) => ({ field: f.field, name: f.name, type: f.type, base64: f.bytes.toString('base64') })),
    }
    const { status, body } = await throttled(this.who, `POST ${path}`, () => this.page.evaluate(async ({ path, payload, extra }) => {
      const csrf = await (await fetch('/api/v1/auth/csrf')).json()
      const cookie = document.cookie.split(';').map((c) => c.trim().split('='))
        .find(([name]) => name === csrf.cookieName)
      const headers: Record<string, string> = { ...extra }
      if (cookie) headers[csrf.headerName] = decodeURIComponent(cookie[1])
      const form = new FormData()
      for (const [name, value] of payload.fields) form.append(name, value)
      for (const [name, value] of payload.json) form.append(name, new Blob([value], { type: 'application/json' }))
      for (const f of payload.files) {
        const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
        form.append(f.field, new File([bytes], f.name, { type: f.type }))
      }
      const response = await fetch(`/api/v1${path}`, { method: 'POST', headers, body: form })
      const text = await response.text()
      return { status: response.status, retryAfter: response.headers.get('Retry-After'), body: text ? JSON.parse(text) : null }
    }, { path, payload, extra }))
    return { status, body }
  }

  /** A call from the page, with the session cookie and the CSRF header, as the interface sends it. */
  async api(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<{ status: number; body: any }> {
    const { status, body: answer } = await throttled(this.who, `${method} ${path}`, () => this.page.evaluate(async ({ method, path, body, extra }) => {
      const csrf = await (await fetch('/api/v1/auth/csrf')).json()
      const cookie = document.cookie.split(';').map((c) => c.trim().split('='))
        .find(([name]) => name === csrf.cookieName)
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extra }
      if (cookie) headers[csrf.headerName] = decodeURIComponent(cookie[1])
      const response = await fetch(`/api/v1${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      return { status: response.status, retryAfter: response.headers.get('Retry-After'), body: text ? JSON.parse(text) : null }
    }, { method, path, body, extra }))
    return { status, body: answer }
  }

  async session(): Promise<any> {
    const result = await this.api('GET', '/auth/session')
    expect(result.status).toBe(200)
    return result.body
  }

  /**
   * Answers the dialog an action opened: a reason (typed, then confirmed), true to confirm,
   * false to cancel. Call it after the click that opens the dialog.
   */
  async respond(answer: string | boolean) {
    const dialog = this.page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    if (typeof answer === 'string') await dialog.getByRole('textbox').fill(answer)
    if (answer === false) await dialog.getByRole('button', { name: 'Cancel' }).click()
    else await dialog.locator('button[type="submit"]').click()
    await expect(dialog).toHaveCount(0)
  }
}

/** The interface again from its start page, signed in (a person whose session ended signs in again). */
export async function ready(person: Person) {
  await person.home()
  const signIn = person.page.getByRole('button', { name: 'Sign in' })
  await expect(signIn.or(person.heading(SIGNED_IN))).toBeVisible()
  if (await signIn.isVisible()) await person.signIn()
}

/**
 * Asks infra/scripts/e2e.sh, through the shared /out folder, to withhold the issuance key from the application in key
 * custody, or to restore it (a DEMO drill of ADR-042's risk: custody unavailable at registration), and waits until it is
 * done. Only the document issuance key's signing is withheld; everything else keeps working.
 */
export async function custody(state: 'withheld' | 'restored') {
  writeFileSync(`/out/custody-${RUN}.want`, state)
  await expect.poll(() => {
    try {
      return readFileSync(`/out/custody-${RUN}.state`, 'utf8').trim()
    } catch {
      return ''
    }
  }, { message: `key custody ${state} by e2e.sh`, timeout: 180_000, intervals: [1_000] }).toBe(state)
}
