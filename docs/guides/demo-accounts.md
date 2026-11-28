# Demonstration accounts

*Copyright (c) 2026 FLYT. Author: Pythagore.*

This guide covers trying every use case by hand on a development machine. It is for
development only: the script refuses any other profile, and it is not a migration, so these
accounts can never reach staging or production.

## Create them

```bash
docker compose up -d --wait
bash infra/scripts/dev-seed-demo.sh
```

The script:

1. adds the demo offices `YDE1` (Yaoundé) and `DLA1` (Douala);
2. registers each account through the real API, because passwords are Argon2id peppered by
   OpenBao and cannot be written in SQL;
3. makes the staff accounts staff at their office through the superuser bootstrap path, as
   `dev-make-staff.sh` does, and records each role in the audit trail;
4. prints the list. The list is also kept in `infra/secrets/demo_accounts` (git-ignored, 0600):
   one line per account, `email|password|role|office`.

Running it again creates only what is missing and never changes a password. If the hourly
registration limit is reached, the script restarts the application, whose limiter is held in
memory.

## The cast

| Account | Role | Office | Typical use |
| --- | --- | --- | --- |
| `applicant@demo.invalid` | APPLICANT | — | Password only; sees no back-office panel and no parcel |
| `intake.yde@demo.invalid` | INTAKE_OFFICER | YDE1 | Reads parcels (applications come with a later slice) |
| `cadastre.yde@demo.invalid` | CADASTRAL_OFFICER | YDE1 | Records and corrects parcels at Yaoundé; the three map views |
| `cadastre.dla@demo.invalid` | CADASTRAL_OFFICER | DLA1 | The same at Douala only: cannot correct a Yaoundé parcel |
| `surveyor.yde@demo.invalid` | CADASTRAL_OFFICER | YDE1 | A second officer at Yaoundé: resolves the alerts raised by `cadastre.yde`'s parcels, which their author cannot |
| `reviewer.yde@demo.invalid` | REVIEWER | YDE1 | Reads parcels everywhere, changes none; claims cases under review and recommends (E-15) |
| `decision.yde@demo.invalid` | DECISION_AUTHORITY | YDE1 | Reads parcels; claims cases pending decision and records simulated decisions (E-15) |
| `supervisor.yde@demo.invalid` | SUPERVISOR | YDE1 | Reads the workload of Yaoundé; confirms second-factor resets there; verifies the audit chain |
| `auditor@demo.invalid` | AUDITOR | YDE1 | Searches audit events, verifies the chain, signs checkpoints |
| `finance.yde@demo.invalid` | FINANCE_OFFICER | YDE1 | Reconciles the DEMO payments on `#/payments` (simulated: no real money moves): reads the requests and the exceptions, resolves exceptions ([payments guide](payments.md)); no parcel access (decision D14) |
| `admin1@demo.invalid`, `admin2@demo.invalid` | SYSTEM_ADMIN | YDE1 | Role requests, custom roles, special grants: one asks, the other approves. No parcel access (D14) |

The authoritative list of what each role may do is the
[permission matrix](../permission-matrix.md).

## First sign-in of a staff account: two security keys

Staff must register two different authenticators. The quickest way to test is Chrome's
virtual keys:

1. Open https://localhost:47000 (exactly `localhost`; the development CA must be trusted, see
   [chapter 8](../technical/08-operations-and-troubleshooting.md)).
2. Press F12, then ⋮ → More tools → **WebAuthn**, tick "Enable virtual authenticator
   environment", and click **Add** (ctap2, usb, defaults).
3. Sign in with the address and password, then register the first key.
4. Click **Add** again for a second virtual authenticator, and register it.
5. Keep the ten recovery codes shown.

Virtual keys exist only in that tab while DevTools is open. Use one Chrome profile per person
and keep DevTools open to stay signed in. Windows Hello plus a phone or USB security key
works too.

If a demo account loses its keys, use the recovery codes, or the supervised reset with
`admin1` asking and `supervisor.yde` confirming.

The conservators `conservator.yde@demo.invalid` and `conservator2.yde@demo.invalid` keep the DEMO
land register at YDE1. `infra/scripts/dev-seed-register.sh` adds its synthetic data: see the
[land register guide](land-register.md).

### Parcels at Douala

```bash
bash infra/scripts/dev-seed-parcels.sh   # after dev-seed-demo.sh
```

Eight synthetic parcels at DLA1, about 40 m square, in Akwa, Bonanjo, Bonapriso, Deido, Bali, New Bell, Makepe and
Bonaberi, recorded as `cadastre.dla@demo.invalid` with real references (`DEMO-PCL-DLA1-<year>-<n>-<check>`) and audited
as `PARCEL_CREATED` by the service `dev-seed-parcels`. `cadastre.dla` sees them in **Parcels** and on the map views;
Yaoundé's staff do not. Running it again adds only what is missing.

It also adds **a neighbourhood**: 140 adjacent lots of a block of Douala III (9.7428–9.7452 °E, 3.9868–3.9892 °N, inside
the Douala aerial imagery), one around each real building and bounded by the real streets, so that the map views show
neighbours sharing their boundaries with the streets between them. They come from `infra/seed/douala-iii-block.geojson`,
derived from OpenStreetMap buildings and streets (© OpenStreetMap contributors, ODbL); they are DEMO lots, not property
boundaries, and they overlap nothing (no alert). Open any parcel whose locality is "Douala III (DEMO block,
OpenStreetMap)" and zoom out.

### The procedures (ADR-042)

To take an immatriculation (procedure A) or a transfer (procedure B) from submission to collection
by hand, the cast has four more accounts at YDE1:

| Account | Role | Typical use |
| --- | --- | --- |
| `conservator3.yde@demo.invalid` | CONSERVATOR | The third conservator. Whoever handled a case never registers it, and each registration needs two signatures: when one conservator has verified a transfer's title, the other two register it |
| `counter.yde@demo.invalid` | INTAKE_OFFICER | The second counter officer: checks the persons `intake.yde` transcribed, and confirms each collection `intake.yde` records by typing the identity number they see presented |
| `secretary.yde@demo.invalid` | COMMISSION_SECRETARY | Records the commission's report of a field visit someone else recorded |
| `documents.yde@demo.invalid` | DOCUMENT_OFFICER | Revokes, cancels or re-issues an issued document, such as a notice of registration (ADR-039) |

No case is seeded. Every staff step of a procedure needs a staff session, and a staff session needs
a security key in the browser; a registration also needs two conservators' signatures with their
keys. The end-to-end run takes both procedures through the real screens
([procedures guide](procedures.md), `e2e/tests/procedures.ts`).

## Professional accounts

```bash
bash infra/scripts/dev-seed-professionals.sh   # after dev-seed-demo.sh
```

| Account | Profession | Office | Typical use |
| --- | --- | --- | --- |
| `notary.yde@demo.invalid` | NOTARY | YDE1 | Once active: looks up a title by its number and deposits a DEMO deed for its client; follows their own deposits ([ADR-041](../adr/041-professional-accounts.md)) |
| `sworn-surveyor.yde@demo.invalid` | SWORN_SURVEYOR | YDE1 | Left verified: only `admin2` may approve or reject it on **Professionals**, because `admin1` verified it. Once active, it holds no operational permission yet |

Neither is a staff account, and no role can be given to them
([professional accounts guide](professional-accounts.md)). The script uses the real workflow,
with no short cut:

1. each account is requested on the public endpoint, as on the form at `#/professional-request`;
2. `admin1` verifies the DEMO credential and proposes YDE1;
3. `admin2` approves the notary's activation.

Steps 2 and 3 call the database functions the application calls, as those two administrators, so
the database applies every rule itself. One of them is that an activation needs two security keys,
and the script holds none. So the first run leaves the notary verified. Sign in as the notary,
register two keys, then run the script again: it approves the activation, and the notary's
**My professional account** offers the lookup and the deposit. The passwords are in
`infra/secrets/demo_accounts`, with the other accounts; the third column holds the profession.

Running it again adds nothing, and leaves alone any status changed by hand (suspended, rejected,
revoked). An activation left waiting for 30 days expires and sends the account back to "requested";
the next run verifies it again.

## What to try

- **Tracking and workload:** the applicant opens a submitted application and reads where it
  stands and whose turn it is, with no officer named. `supervisor.yde` opens **Workload**: the
  stages of YDE1 against their DEMO targets, who holds what, and how long the stages took.

- **Four eyes:** `admin1` requests a role for `reviewer.yde`; `admin1` cannot approve it;
  `admin2` approves.
- **Parcels:** `cadastre.yde` records a parcel at YDE1, tries a self-intersecting polygon
  (refused with its reason), switches views, then corrects the parcel. `cadastre.dla` finds
  it but cannot correct it. `reviewer.yde` reads it. `admin1` and the applicant see nothing.
- **Overlap alerts (E-11):** `cadastre.yde` records a parcel over an existing one, opens
  **Alerts**, and sees the review but no resolution form (author of a compared version).
  `surveyor.yde` opens the same alert, zooms to the intersection and resolves it with an
  outcome and a note. `cadastre.dla` reaches only alerts involving a Douala parcel.
- **Applications (E-12):** `applicant` opens **My applications**, starts the DEMO type, saves an
  incomplete draft, tries to submit (every missing item is listed), names an active parcel
  (for example one recorded by `cadastre.yde`), completes the form and submits: the reference
  `DEMO-APP-...` appears. Nobody else can open it. Before submitting, upload a PDF, JPEG or PNG
  for each document (a renamed `.html` or `.exe` is refused, whatever its name).
- **Completeness (E-14):** `intake.yde` opens **Cases**, sees the application `applicant`
  submitted and what is missing, requests a document with a message; `applicant` adds it
  and responds; `intake.yde` accepts (impossible while anything required is missing).
- **Review and decision (E-15):** `reviewer.yde` opens **Review**, claims the accepted case
  and recommends with a finding. `decision.yde` opens **Review**, claims it and records a
  simulated decision with grounds and at least one cited document. The decision is impossible
  while an overlap alert on the parcel is open: resolve it first as `surveyor.yde`.
  `applicant` reads the decision, marked "Simulated decision — no legal effect", and prints
  it; never the finding.
- **Professional accounts (ADR-041):** the active `notary.yde` looks up the title proposed by
  `dev-seed-register.sh` once a conservator has signed it, then deposits a sale with a deed and a
  client whose name and number contain `DEMO`; `conservator.yde` sees the deposit's channel and the
  notary on the title page. `admin2` approves or rejects `sworn-surveyor.yde`; `admin1` cannot.
- **Audit:** `auditor` finds `PARCEL_CREATED`, `APPLICATION_SUBMITTED`, `CONFLICT_ALERT_RESOLVED`, `CASE_CLAIMED`, `DECISION_RECORDED`, `ROLE_GRANTED` and every refusal, then
  verifies the chain.

A parcel inside the synthetic satellite imagery
(`bash infra/scripts/maps-synthetic-imagery.sh --if-absent`):

```json
{"type":"Polygon","coordinates":[[[11.5,3.87],[11.5003,3.87],[11.5003,3.8703],[11.5,3.8703],[11.5,3.87]]]}
```

## Start again

`docker compose down -v` deletes all data, including these accounts. Then delete
`infra/secrets/demo_accounts`, start the stack, and run the script again. If you delete only
the file, the accounts remain but the script reports them as unusable: their passwords are
lost.
