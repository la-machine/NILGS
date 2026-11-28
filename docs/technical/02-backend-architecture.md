# 2. Backend architecture

*Copyright (c) 2026 FLYT. Author: Pythagore.*

## A modular monolith

The backend is one Spring Boot application in one Maven module
([ADR-001](../adr/001-modular-monolith.md)). Each direct sub-package of `org.snigf.mvp`
is an **application module** (a bounded context). Spring Modulith verifies on every build
(`ModularityTest`) that modules use each other only through their root package, their
**published API**.

| Module | Package | Kind | State |
| --- | --- | --- | --- |
| Shared | `org.snigf.mvp.shared` | open module: configuration guard, web filters, security baseline, ids | implemented |
| Keys | `org.snigf.mvp.keys` | technical: key custody through OpenBao | implemented |
| Audit | `org.snigf.mvp.audit` | business: audit trail, verification, checkpoints; each event's subjects (the case or parcels it is about, with their office at the time, ADR-038), office-scoped event search and the case or parcel timeline (`AuditTrail.timeline`) | implemented; E-18 ([ADR-038](../adr/038-audit-subjects-and-case-timeline.md), [guide](../guides/audit-trail.md#case-and-parcel-timeline-e-18)) |
| Identity | `org.snigf.mvp.identity` | business: accounts, password login, sessions, CSRF, throttling, WebAuthn second factor, recovery codes, roles and permissions, administration | security step 4 implemented ([authentication guide](../guides/authentication-and-sessions.md), [roles guide](../guides/roles-and-administration.md)) |
| Parcel | `org.snigf.mvp.parcel` | business: parcel references, geometry validation (PostGIS), versions, corrections, idempotent creation | slice 1 implemented |
| Maps | `org.snigf.mvp.maps` | business: map backgrounds (technical, geographic, satellite), manifests, authenticated tile delivery; no external provider | slice 1 implemented ([ADR-029](../adr/029-map-views-and-sovereign-map-data.md), [map data guide](../guides/map-data.md)) |
| Application | `org.snigf.mvp.application` | business: service requests: the type catalogue (configured, versioned; a procedure's type carries its stages, ADR-042, [guide](../guides/procedures.md)), the applicant's drafts, the idempotent submission; the nine states guarded by the database | E-12 and E-14 implemented: drafts, submission, the completeness review with staff cases ([ADR-032](../adr/032-applications-drafts-and-submission.md), [ADR-034](../adr/034-completeness-review.md), [guide](../guides/applications.md)); review and decision through the `review` module (E-15), which reads cases through `ApplicationWorkflow` and gives the applicant's view its decision through `DecisionLookup`; the payment gate on acceptance through `PaymentLookup` (E-17) |
| Conflict | `org.snigf.mvp.conflict` | business: overlap and duplicate alerts between parcel versions (detected by the database on every version written), the detection policy, a parcel's alerts | E-10 and E-11 implemented: detection, review by office, resolution with separation of duties ([ADR-030](../adr/030-overlap-and-duplicate-detection.md), [ADR-031](../adr/031-alert-review-and-resolution.md), [guide](../guides/conflict-detection.md)) |
| Document | `org.snigf.mvp.document` | business: supporting documents: upload (staged, recognised from the bytes, stored under random keys), versions, downloads with the hash checked, orphan cleanup | E-13 implemented ([ADR-033](../adr/033-documents-upload-and-storage.md), [guide](../guides/documents.md)); scanning and object storage with the pilot (P-02) |
| Review | `org.snigf.mvp.review` | business: substantive review and simulated decision: assignment by claim, recommendations with findings, returns, decisions with grounds and cited documents; separation of duties and the open-alert gate enforced by the database | E-15 implemented ([ADR-035](../adr/035-review-and-simulated-decision.md), [guide](../guides/applications.md#review-and-simulated-decision-e-15)) |
| Payment | `org.snigf.mvp.payment` | business: **simulated payment, no real money moves**: the DEMO fee catalogue (configured, versioned), the applicant's payment with an `Idempotency-Key`, the provider port (`PaymentProvider`, only the DEMO simulator approved) and its adapter, signed callbacks reconciled by reference and amount in the database, expiry, the finance officer's exceptions | E-17 implemented ([ADR-037](../adr/037-simulated-payment-and-reconciliation.md), [guide](../guides/payments.md)); implements the `application` module's `PaymentLookup`, which the completeness review asks before acceptance |
| Issuance | `org.snigf.mvp.issuance` | business: documents issued by SNIGF (**DEMO only**, no legal effect: the submission acknowledgment, Slice 1, and the notice of registration, ADR-042 step 7): the PDF from a versioned template (PDFBox, QR code with ZXing), the registry with a manifest signed by the dedicated OpenBao key, the exact PDF kept, public verification by number or by file, statuses (valid, superseded, revoked, cancelled), the document officer's incident queue | Slice 1 implemented ([ADR-039](../adr/039-issued-documents-and-verification.md), [guide](../guides/issued-documents.md)); listens to the `application` module's `ApplicationSubmitted` event and reads the case through `ApplicationDirectory.submitted`; listens to the `register` module's `CaseInscriptionRegistered` (step 7) and reads the notice's facts through `registration_notice_facts()` |
| Records | `org.snigf.mvp.records` | shared: officer-signed records (ADR-019): the canonical encoding, the officer's WebAuthn signature (through `identity.OfficerSignatures`), the `RECORD` key's seal, and verifying both. It stores nothing; the owning module does |
| Register | `org.snigf.mvp.register` | business: the **DEMO** land register (Slice 2, ADR-040, no legal effect): parties, proposals, signed inscriptions, deposits, conflicts, overdue locks, re-verification; the CREATION proposed from an approved procedure A case and "Approved, to register" (ADR-042 step 5, V34, checked by the database at the proposal and the signature); and the professional channel (ADR-041): the restricted title lookup and deposits through a notary's account, with their own deposits only. Every write is a database function (V21, V26); holders and charges are derived, never edited ([land register guide](../guides/land-register.md)) |
| Professional | `org.snigf.mvp.professional` | business: external professional accounts (Slice 3, ADR-041): the public request, verification with evidence, approval by a second administrator, suspension, reinstatement, revocation, offices. It creates accounts through `identity.AccountRegistration` and keeps evidence through `document.DocumentFiles`; every write is a database function (V24); it grants no business permission by itself ([professional accounts guide](../guides/professional-accounts.md)) |
| Records retention | `org.snigf.mvp.retention` | business: retention metadata and legal holds (Slice 3, ADR-041 D18): the class of each kept record, set by the database; holds placed by one system administrator and released by two; `record_disposal_allowed`, always false while no schedule is approved. Reads need `records.retention.read` and are audited; every write is a database function (V30); nothing is deleted ([professional accounts guide](../guides/professional-accounts.md#retention-and-legal-holds-d18)) |
| Procedures | `org.snigf.mvp.procedure` | business: procedures A and B between intake and decision (Slice 4, ADR-042, DEMO): the stage records of a case, each by the officer its permission names, with evidence; corrections as new records; the gate on approval, a trigger on the review module's tables. Step 4: the publication and its notice, objections recorded at the counter (`ObjectionService`) and decided by a supervisor, the public notices (`PublicNoticeController`, throttled by `NoticeRateLimiter`, settings in `ProcedureProperties`). Step 5a (ADR-043): the persons of a case at intake (`PartyService`, `PartyController`): counter documents, identities, the ownership statement and mandates transcribed, each checked by a second officer. Step 5b: the reconsideration of an approved case in a new review round (`ProcedureService.reconsider`). Step 6: procedure B's two stages, the case's deposit and duty receipts on the procedure view (`ProcedureRepository.caseDeposit`); the TRANSFER from a case is the register module's (`RegisterService.proposeTransferFromCase`). Step 7: the collection of the notice, recorded by a counter officer (`ProcedureService.recordDelivery`), then confirmed by a second one typing the identity presented (`confirmDelivery`) or rejected with a reason (`rejectDelivery`), V38. Every write is a database function (V32, V33, V35, V36, V37, V38); files kept through `document.DocumentFiles` ([procedures guide](../guides/procedures.md)) |
| Reporting | `org.snigf.mvp.reporting` | business: read-only reports: an office's workload (counts per state, cases under way against DEMO stage targets, load per person, stage durations), computed by database functions from the transition table only | E-16 implemented ([ADR-036](../adr/036-tracking-and-workload-report.md), [guide](../guides/tracking-and-workload.md)); the applicant's tracking is the `application` module's `Tracking` projection |

`shared` is declared `Type.OPEN`: every module may use it, and it contains no business
rules. It holds `DatabaseActor` (names the actor of the transaction to the database, for
row-level security, ADR-032) and `CheckCharacter` (the ISO 7064 check character of every DEMO
reference).

## Inside a module: DDD layers

Every business module has four packages, and dependencies point inwards only
([ADR-021](../adr/021-ddd-layering-inside-modules.md)):

```text
org.snigf.mvp.<module>                    published API: interfaces + value types
org.snigf.mvp.<module>.domain             rules, entities, value objects, repository interfaces
                                          (plain Java: no Spring, JDBC, Jackson, files, logging)
org.snigf.mvp.<module>.application        use cases, transactions, ports, settings
org.snigf.mvp.<module>.infrastructure.*   adapters: persistence, archive, security, scheduling,
                                          health, config

infrastructure ──► application ──► domain ──► published API
```

`DddLayeringTest` (ArchUnit) enforces the arrows. A domain rule can therefore be
unit-tested in milliseconds with an in-memory repository, and each adapter is
integration-tested against real PostGIS.

### Example: the audit module

| Layer | Classes |
| --- | --- |
| Published API | `AuditRecorder`, `AuditTrail`, `AuditEvent`, `AuditAction`, `AuditOutcome`, `AuditReceipt`, `AuditedPrincipal`, `SystemActor`, `Checkpoint`, `AuditEncoding`, `ChainVerification`, `CheckpointCheck`, `MismatchKind`, `AuditIntegrityException` |
| Domain | `ChainedEvent` (canonical encoding and hash), `ChainVerifier`, `CheckpointEvidence`, `Actor`, `AuditDetails`, `ChainHead`, `UnreadableCheckpoint`, `AuditEventRepository`, `CheckpointRepository` |
| Application | `AuditRecordingService`, `ChainVerificationService`, `AuditTrailService`, ports `AuditRequestContext`, `CheckpointArchive`, `AuditChainMonitor`, settings `AuditProperties` |
| Infrastructure | `persistence/JdbcAuditEventRepository`, `persistence/JdbcCheckpointRepository`, `archive/FileCheckpointArchive`, `security/SecurityAuditRequestContext`, `health/AuditChainHealthIndicator`, `scheduling/AuditSchedule`, `config/AuditConfiguration` |

The keys module is technical: it adapts OpenBao and has no domain model, so it keeps a
single `internal` package (`OpenBaoClient`, `OpenBaoKeyService`, `EphemeralKeyService`,
`KeyServiceSelfTest`, `KeysHealthIndicator`, `KeysConfiguration`).

## Startup sequence

What happens between `java -jar` and the first request. A failure at any step stops the
process with the message shown, before the web server accepts a connection.

1. **Entry point** (`backend/docker-entrypoint.sh`, container only). It copies the
   database client key to the tmpfs `/run/snigf-keys` with mode 0600, then starts Java.
   The PostgreSQL driver refuses group- or world-readable keys, and Docker Desktop mounts
   secrets as 0777.
2. **Configuration.** Spring reads `application.yaml`, the active profile file and its
   profile group:
   - `dev`, `staging` and `prod` each add `transport-security` and `key-custody`;
   - `test` adds nothing.

   It then imports `.env` (when run from the IDE) and the secrets directory as a config
   tree, and binds and validates `snigf.*`. A missing or invalid value fails here.
3. **`EnvironmentGuard`**, which checks every unsafe combination: profile, database
   role, TLS, mutual TLS, management address, OpenBao URL and TLS, key provider,
   duplicate key names, password presence. Failure: `Unsafe configuration, refusing to
   start:` followed by one line per violation.
4. **`AuditConfiguration`** refuses disabled audit schedules outside tests and a relative
   checkpoint directory outside development. Failure: `Unsafe audit configuration,
   refusing to start:`. **`IdentityConfiguration`** refuses, outside tests, weak Argon2
   cost, a password minimum under 12, cookies without the `__Host-` prefix, a `SameSite`
   other than Strict or Lax, and an idle limit above the absolute limit. Failure:
   `Unsafe identity configuration, refusing to start:`.
5. **`KeysConfiguration`** builds the OpenBao client: a JDK HTTP client restricted to
   the `snigf-openbao` SSL bundle (TLS 1.3, client certificate, host name check, no
   redirects).
6. **`KeyServiceSelfTest`** logs in to OpenBao with the certificate. For every key it
   checks the type and custody flags, then signs and verifies, seals and opens, MACs and
   verifies, and confirms each operation rejects tampered input. Failure:
   `KeyServiceException: key custody self-test failed: ...`.
7. **`FileCheckpointArchive`** creates and restricts the checkpoint directory (0700)
   and checks that it is writable.
8. **Web server** starts on `SNIGF_APP_PORT` with the `snigf-server` SSL bundle (TLS 1.3,
   client certificate required). Management starts on `127.0.0.1:SNIGF_MANAGEMENT_PORT`.
9. **Ready.** `ApplicationReadyEvent` fires and, if `SNIGF_AUDIT_VERIFY_ON_STARTUP`, a
   virtual thread verifies the whole audit chain. The readiness group (`readinessState`,
   `db`, `keys`) turns UP, the container health check passes, and Compose starts `web`.

## Request lifecycle

A browser call to `GET https://localhost:47000/api/v1/...`:

1. **Caddy** terminates TLS 1.3 and adds the security headers (HSTS, CSP, frame-ancestors,
   ...).
2. **Caddy → app.** For `/api/*`, Caddy opens mutual TLS 1.3 to `app` with the
   `web_client` certificate. It verifies the app's certificate against the SNIGF CA and
   the name `app`, and writes the browser's address into
   `SNIGF_PROXY_CLIENT_ADDRESS_HEADER`, overwriting any client value.
3. **Tomcat** requires a client certificate that chains to the SNIGF CA; without one,
   the TLS handshake fails.
4. **`CorrelationIdFilter`** (first filter) generates a server-side UUID and puts it in
   the logging context (MDC `correlationId`), a request attribute and the response header
   `X-Correlation-Id`. A client-supplied id is never used.
5. **`ClientCertificateFilter`** admits only allowed certificate CNs. Otherwise it
   answers 403 `TRANSPORT_CLIENT_REJECTED`. On admission it marks the request so
   `ClientAddress` may believe the proxy's address header.
6. **Spring Session** loads the session named by the `__Host-snigf-session` cookie from
   PostgreSQL. **Spring Security** then applies `SecurityConfiguration`:
   - `SessionSecurityContextRepository` reads the user id, level and login time (plain
     values only), enforces the absolute limit, and rebuilds the principal
     (`AuthenticatedUser`) from the database;
   - the CSRF filter checks the `X-XSRF-TOKEN` header on every state-changing call;
   - access rules apply: public health, CSRF, login and registration; any session for
     `/auth/session` and `/auth/logout`; a **full** session for everything else under
     `/api/v1`, plus the method's `@PreAuthorize`, which is always
     `@access.can(authentication, '<permission>')`, `@access.canAt(..., officeCode)`,
     `@access.canAtAny(..., offices)` for a record of two offices (an alert, ADR-031),
     `@access.canOwn(...)` for the caller's own records (applications, ADR-032),
     `@access.canAssigned(...)` for a permission held at scope ASSIGNED (reviews, ADR-035), the
     service then checking the assignment, or
     `@access.canSomewhere(...)` (ADR-025): a role permission, or else a special grant in force, whose use `Access`
     takes before the controller runs; everything else denied.

   Without a session the answer is 401 `AUTH_REQUIRED`. A refused authenticated call
   gets 403 `ACCESS_DENIED` (or `CSRF_INVALID`) and an `ACCESS_DENIED` audit event.
7. **Controller → service.** The service runs the business transaction and calls
   `AuditRecorder.record(...)` inside it. The actor, roles, address and correlation id
   come from the security context and the request.
8. **Special-grant uses** are settled by `SpecialGrantUseInterceptor` when the response is
   complete: kept and audited on success, given back and audited on failure.
9. **Errors** are RFC 9457 problem details with stable codes. Stack traces, messages
   and exception names are never returned to clients.

## Cross-cutting conventions

| Concern | Convention | Where |
| --- | --- | --- |
| Identifiers | UUIDv7 (time-ordered, random tail) | `shared.id.UuidV7`, [ADR-008](../adr/008-uuidv7-keys.md) |
| Time | Database clock for anything recorded (`clock_timestamp()`), UTC everywhere | V3 trigger |
| Transactions | Services own them; audit events join them (READ COMMITTED) | `AuditRecorder` |
| Errors | RFC 9457, stable `code`, no internals | [ADR-011](../adr/011-problem-details.md) |
| Endpoints | Controllers in `<module>.infrastructure.web`; each method has `@PreAuthorize` or `@PublicEndpoint` | `EndpointAnnotationArchTest` |
| Principal | `@AuthenticationPrincipal AuthenticatedUser`, rebuilt per request; never stored in the session | [ADR-022](../adr/022-plain-value-sessions.md) |
| Logging | Plain text in `dev` and `test`; ECS JSON in `staging` and `prod`; never secrets, codes, session ids or full GeoJSON | `application*.yaml` |
| Keys | Only through `KeyService`, by purpose (`SigningKey`, `EncryptionKey`, `MacKey`) | [key custody guide](../guides/key-custody-openbao.md) |
| Settings | `.env` → `SNIGF_*` → validated `snigf.*` records; no silent defaults | [chapter 5](05-configuration-reference.md) |
| Virtual threads | Enabled (`spring.threads.virtual.enabled`) | `application.yaml` |

## Health contributors

All are served on the loopback management port only.

| Contributor | Meaning | In readiness | Bean |
| --- | --- | --- | --- |
| `readinessState` | Spring's own state | yes | Spring Boot |
| `db` | A connection to PostgreSQL as `snigf_app` works | yes | Spring Boot |
| `keys` | OpenBao answers and the token is valid (token self-lookup) | yes | `KeysHealthIndicator` |
| `auditChain` | Latest full verification of the audit chain; UNKNOWN before one ran, DOWN after a failure | **no**: a broken chain is an incident, not a reason to go offline | `AuditChainHealthIndicator` |
| `diskSpace`, `ping`, `livenessState` | Spring Boot defaults | liveness/none | Spring Boot |

Details are hidden (`show-details: never`); diagnose with the commands in
[chapter 8](08-operations-and-troubleshooting.md).
