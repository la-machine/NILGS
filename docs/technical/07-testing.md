# 7. Testing

*Copyright (c) 2026 FLYT. Author: Pythagore.*

## Suites

| Suite | Command | Needs | Proves |
| --- | --- | --- | --- |
| Backend unit (`*Test`) | `cd backend && ./mvnw test` | JDK 25 | domain rules, guards, encodings, layering, module boundaries |
| Backend integration (`*IT`) | `cd backend && ./mvnw verify` | JDK 25 + Docker | the application against real PostGIS, as `snigf_app` |
| Database (pgTAP) | `docker compose --profile test run --rm --build dbtest` | Docker | grants, constraints, triggers, geometry, audit chain, function hardening, roles and grants (09), the approval workflow (10), checkpoints (11), supervised reset and key removal (12), overlap and duplicate detection on the Baseline's fixture set (13), resolution by special grant and the note bound (14), applications under row-level security (15), documents (16), the completeness review (17), review and simulated decision (18), tracking and workload (19), simulated payment and reconciliation (20), audit subjects (21), issued documents and verification (22); concurrent chain test with pgbench |
| End-to-end (Chromium) | `bash infra/scripts/e2e.sh` | running development stack | sign-in with security keys, four-eyes role assignment and custom role, special grant spent only by the confirmed action, audit verification by auditor and supervisor, recovery, parcels and the three map views (only our own origin contacted, no CSP violation), the DEMO acknowledgment issued on submission, downloaded and verified signed out (exact file authentic, an edited copy altered) and the incident resolved by the document officer ([guide](../guides/end-to-end-testing.md)) |
| Security probe | `docker compose --profile test run --rm --build security-probe` | running stack | every transport and key-custody guarantee, each refusal for its reason |
| Segmentation probe | `docker compose --profile test run --rm segmentation-probe` | running stack | the proxy's network reaches neither the database, OpenBao nor the internet |
| Frontend | `cd frontend && npm run lint && npm test && npm run build` | Node 24 | lint (oxlint), structure rules and signatures (`scripts/check-architecture.mjs`); unit and component tests in jsdom (Vitest, 90: technical-view geometry and drawing, measurement, the three map views and their unavailable and offline states, GeoJSON reading, the recording form sending exactly what was typed and showing refusals at the field, dialogs, addresses, permission helpers, navigation by session, every input pattern, audit actions in step with the server, a parcel's alerts and their history, the alert review: map, the author told why not, outcome and note sent with the version read, a stale alert reloaded, who may resolve, an application draft saved with its version, created once, submitted after confirmation, missing items shown in the summary and at their field, the documents of an application: latest file as a download, earlier versions folded, a file refused before sending, uploaded with a key, a server refusal in words, no upload once submitted, a case: what is missing in words, acceptance refused until complete, the missing documents ticked for a request with its message, no decision for readers only, the applicant's response with its message, the simulated decision recorded with grounds and a citation after confirmation, refused without a citation, blocked by an open alert, the recommender told why not, a reviewer's claim, the notice on every recorded decision, where an application stands for its applicant and whose turn it is, a party named in the applicant's history and a person in the staff's, the workload's stages against their targets, the overdue cases flagged and opened only for readers of the office's cases, durations in words, the DEMO payment said to move no real money, paid once with a key, offered again after a failure, waited for while pending, the acceptance held until it is paid, the finance officer's exceptions resolved with a note after confirmation and the requests by status, the audit timeline in order and in words with who acted and the office, an altered event shown, the office-only notice, nothing for an unreadable record, the DEMO acknowledgment said to have no legal value with its exact PDF and verification page, asked for once when it could not be issued and only shown to the office, a verification by number confirming the record and never the paper, a malformed number refused before sending, an identical file authentic, an altered one flagged, a file from elsewhere not accused, a replacement linked, the document officer's revocation with a reason after confirmation, an incident resolved once with a note and the version read, each part only for its permission); type-check (English texts against French), build |
| Map tools | `bash infra/scripts/maps-synthetic-imagery.sh` | Docker | the import pipeline end to end: GeoTIFF → raster PMTiles → manifest → installed ([guide](../guides/map-data.md)) |
| Offline checkpoint | `bash infra/scripts/verify-checkpoint.sh keys.json checkpoint-*.json` | bash, OpenSSL 3 | checkpoint files are authentic |

On Windows, set `JAVA_HOME` to a JDK 25 before running Maven. The enforcer rule refuses
older JDKs with "Detected JDK ... is version 17 ... not in the allowed range [25,)".

## Backend tests by area

| Area | Tests |
| --- | --- |
| Architecture | `ModularityTest` (module boundaries), `DddLayeringTest` (layer rules), `ComposeImageParityTest` (test image = Compose image), `DocumentationSyncTest` (the manual lists every setting, secret, migration, module, service, health contributor, audit action, ADR and guide) |
| Configuration | `ProdStartupGuardTest` (environment guard), `AuditConfigurationTest`, `IdentityInfrastructureTest` (identity settings) |
| Web | `CorrelationIdFilterTest`, `ClientCertificateFilterTest`, `ClientAddressTest` |
| Keys | `EphemeralKeyServiceTest`, `OpenBaoKeyServiceTest` (OpenBao HTTP contract with a mock server) |
| Audit domain | `ChainVerifierTest` (every tampering kind against an in-memory chain), `AuditDomainRulesTest` |
| Audit rules (D5, D6) | `FileCheckpointArchiveTest` (a checkpoint file is never replaced, even by racing writers), `AuditReadingScopeTest` (no office-scoped audit reading before ADR-027) |
| Audit integration | `AuditRecorderIT` (transactions, actors, immutability), `CanonicalHashParityIT` (Java and SQL produce identical bytes), `AuditChainIT` (checkpoints, offline verification, superuser tampering) |
| Identity | `IdentityRulesTest` (password policy, e-mail, lockout), `IdentityInfrastructureTest` (peppered Argon2id, plain-value sessions, pinned password list), `SessionSecurityContextRepositoryTest` (absolute limit, authorities), `AuthFlowIT` (13 end-to-end scenarios), `MfaFlowIT` (10 WebAuthn scenarios with webauthn4j authenticator emulators: enrolment, login, phishing origin, replay, another account's key, recovery, lockout), `RecoveryCodeTest`, `CeremonyStoreTest`, `EndpointAnnotationArchTest` |
| Roles and administration | `PermissionMatrixTest` (document = code, catalogue rules, scopes, no combined role, custom role validation), `PermissionCatalogueCheckTest`, `RoleSeedIT` (V7 seeded exactly the code's catalogue and baseline roles), `PermissionMatrixIT` (every staff role × every protected endpoint at its reach, own, office or assigned; applicants none), `AdminFlowIT` (four-eyes role requests, revocations, SoD, what the application's database account can no longer do, second-factor reset), `RoleAdministrationIT` (four eyes, self-benefit, immutable baseline, retirement, SoD, the new role takes effect), `SpecialGrantIT` (four eyes, beneficiary, end date, use limit, concurrent uses, refund on failure, audit of uses, revocation, administration not delegable), `SecurityKeysIT` (list and remove one's own keys, a removed key no longer signs in, the last key stays), `SecondFactorResetIT` (request, supervisor confirmation, three people, other offices, expiry, what the application's account cannot do), `AuditApiIT` (search audited, checkpoint verifiable offline, broken chain refused, auditors only) |
| Parcels | `ParcelDomainTest` (reference check character, rules, display zone), `ParcelApiIT` (creation with idempotency and replay, every geometry refusal audited, correction and stale version, versions, search, permissions by office) |
| Conflicts | `ConflictPolicyTest` (thresholds within the database's bounds), `ConflictDetectionIT` (overlap in the answer, audited and listed for the parcel's reviewers only, edge and corner contact raise nothing, copies and rewritten references are duplicates, corrections supersede and are checked afresh, thresholds from the settings), `ConflictAlertTest` (author, offices, note bounds), `AlertResolutionSoDIT` (office list, review map in one zone, the author refused and audited, note and stale version, a colleague resolves once, other offices and roles refused, an alert of two offices resolved from either, the database refuses the author when the service is bypassed) |
| Applications | `ApplicationDomainTest` (references and their check character, legal moves, a draft may be incomplete never wrong, a submission names every missing item, a definition is checked), `ApplicationIT` (draft without reference, incomplete submission lists every item and stays a draft, a parcel reference with a wrong check character, idempotent submission with one reference, frozen once submitted, IDOR: another applicant gets 404 everywhere and the attempts are audited, staff 403, no row without an actor), `ApplicationTypeConfigIT` (C4: the DEMO type and its three DEMO categories, a changed definition is a new version, audited, a draft moves to it when saved, an invalid catalogue refused whole), `CompletenessIT` (the office queue; a missing category shown as missing; acceptance with missing items 409 with every item; the request-info round trip keeps both document versions and the whole history; files during a request only in the categories asked for; invalid transitions 409 and audited; other offices, cadastral officers and the applicant refused; a request names categories of the type and explains itself) |
| Review and decision | `ReviewIT` (claimed by one reviewer, invisible to the others; the reviewer never decides, 403; a decision without grounds 422 `GROUNDS_REQUIRED`, without citations `CITATIONS_REQUIRED`; an open overlap alert 409 `OPEN_ALERT`; returned, recommended again, a decision on a case not pending decision 409 `INVALID_TRANSITION`; decided once; the applicant reads the simulated decision and nothing of the review; whoever recommended never decides even holding both roles; the applicant's payload passes `ApplicantPayloadSchema`), pgTAP `18` |
| Tracking and workload | `TrackingTest` (parties never people, no reason, the date entered from the last move, the pending request, whose turn), `StageTargetsTest` (targets above zero, at most a year, only for working states, checked when the settings are read), `TrackingIT` (a whole life through `ApplicantPayloadSchema`: only allowed fields, parties never people, no staff name, finding, return reason or recommendation code at any step), `WorkloadIT` (counts per state, open and overdue per stage, who holds a case, stays counted from the transition table, the queue oldest first and filtered, `STATE_NOT_LISTED`; other offices, intake officers and applicants refused; nothing of the applicant, the form or the review in the report), pgTAP `19` (who reads the functions, the raw stays closed to the application, since from the last move, overdue against the targets given, durations between two moves, the transition table unchangeable) |
| Simulated payment | `PaymentDomainTest` (DEMO-PAY references and their check character, expiry as of now, the standing, fee definitions, which outcomes are exceptions), `DemoSimulatorProviderTest` (provider identity, headers, the skew window at its edges, any change to body or timestamp, an unknown key version, an oversized body never verified, the DEMO protocol only, custody unreachable is not the sender's fault), `PaymentIT` (the six outcomes, paid and matched, failed then paid again, pending then expired, duplicate, unmatched reference, amount mismatch; a success after expiry with and without the sweep; eight concurrent copies of one callback recorded once, six concurrent successes paying once; unsigned, forged, tampered, replayed, unvouched and non-DEMO callbacks rejected and nothing stored; ownership, `Idempotency-Key` required and replayed, the provider unreachable, the finance lists and resolutions), `CompletenessIT` (the gate: `PAYMENT_REQUIRED` until paid), pgTAP `20` (fee versions never overlap or change, what a request owes, one at a time, the 7-day bound, nobody else's request, only the simulator, every outcome, duplicates, expiry by `expires_at`, final statuses, append-only reports, the sweep, the gate, the finance views and resolutions) |
| Audit timeline | `AuditDomainRulesTest` (canonical v2 with subjects, the subjects in the hash), `AuditReadingScopeTest` (only event search and the timeline are office-scoped), `TimelineIT` (a whole case: the auditor reads every event oldest first, the draft's included, each intact; the office's supervisor the same from the submission on, never the draft's; a supervisor elsewhere 404, a reviewer 403; the office-scoped search; Java and SQL canonical v2 agree; an altered row shows), pgTAP `21` (subjects of parcels, alerts across two offices, drafts and submitted applications; the caller's claim replaced; v1 kept; the chain mixing v1 and v2 verifies; who reads; moving an event to another office detected) |
| Documents | `TikaContentInspectorTest` (PDF, JPEG, PNG recognised from bytes; HTML or an executable named .pdf, an image named .pdf, a name without extension refused; PDF scripts, escaped names, embedded files, launch actions, encryption, a missing end refused; an image over the pixel limit or truncated refused), `FileDocumentStorageTest` (staged, hashed, random keys, size limit leaves nothing, key-shaped paths only, cleanup listing), `DocumentNameTest`, `DocumentIT` (versions kept and downloaded as attachments with the right headers and bytes; disguised, oversized and active-content files refused and audited with nothing kept; another applicant 404, staff 403; idempotent retry; version limit; a submitted application takes no more; orphans removed, referenced files kept; altered bytes never served and audited) |
| Maps | `FileMapDataStoreTest` (manifest rules, size limit, paths kept inside the data directory, glyph names), `MapApiIT` (catalogue with reasons, range delivery, refused to sessions without `parcel.read`); `PermissionMatrixTest.relativeScopesNeverCountAsEverywhere` |
| Whole application | `ApplicationSmokeIT` (health, 401 for anonymous calls, least-privilege role) |
| Ids | `UuidV7Test` |

The land register (ADR-040): pgTAP `23_land_register` holds every invariant in the database, and
`db-test.sh` races 200 deposits on one title (exactly one holds, every other is recorded in
conflict). `OfficerSignatureIT` runs the signing ceremony with emulated authenticators: a valid
signature, a tampered record, another officer's key, a replay, an expired challenge, a sign-in
ceremony reused, a removed key. `RegisterIT` runs each operation and refusal through the endpoints,
and tampers with a row behind the signatures to show verification finds it; re-encoding a registered
row in Java and comparing it with the bytes the database signed is the canonical-encoding parity test.
It also covers a deposit's documents: the checks of ADR-033, replacement with the original kept, the
deposit's lifecycle, a signature failing when a document is added during it, the orphan cleanup keeping
their files, a changed file never served, and access by office.

Procedures A and B (ADR-042, [guide](../guides/procedures.md)), step 2:

- **pgTAP `32`:** the stage catalogue, fixed and append-only; every reason a procedure is refused for; the seven
  permissions and their roles; the commission's report, owned by its secretary, the only one that can be granted
  specially.
- **Java:** `ProcedureTest` (the same reasons in the code); `ApplicationTypeConfigIT` (the three DEMO types, the
  catalogue equal in code and database, an invalid procedure refused by both); `PermissionMatrixTest`, `RoleSeedIT`.

Step 3:

- **pgTAP `33`:** every refusal of `procedure_stage_record_add`; the correction chain, nothing updated or deleted; the
  commission's report never by the visit's officer; the gate on an approval recommendation and an approved decision,
  a refusal never gated; a stage officer never claims the case; the applicant's statuses only; another office reads none.
- **Java:** `ProcedureIT` (procedure A through the API, files, corrections, the gate, the applicant's projection, the
  audit); `PermissionMatrixIT` (`READ_CASE` and `STAGE_RECORDER` reach); `EndpointAnnotationArchTest` (every permission
  a rule names).
- **Vitest:** `procedures.test.tsx` and the navigation.

Step 3 verified, and step 4:

- **pgTAP `33`** adds the step 3 verification: a stage file's recorded hash is never changed nor its record deleted; a
  corrected visit leaves its report kept but `OUTDATED` (staff, queue, applicant), refuses the recommendation with
  `REPORT_ON_SUPERSEDED_VISIT`, and the decision trigger catches it on its own.
- **pgTAP `34`:** publication only after the stages before it, the period bounded, the notice append-only; the public
  function's exact result type; every refusal of an objection and of its decision; the retry key; the late objection;
  the identity column not granted, masked for other readers; the block on recommendations and decisions, a refusal
  included; an upheld objection sending a stage back and a new publication; `procedure_registration_problems`.
  It moves a notice's period into the past by disabling its append-only trigger inside the test transaction.
- **Java:** `ProcedureIT` (the stage file's hash, bytes, readers, tampering and audit; the journey from publication
  to approval recommended through two objections); `PermissionMatrixIT` (five more endpoints); `NoticeRateLimiterTest`.
- **Vitest:** `procedures.test.tsx` (publication, notice, counter form with one retry key, decision form, objection
  queue, public notices) and the navigation.

The persons of a case (ADR-043 step 5a, V35):
- **pgTAP `36`:** the declaration's rules (capacity, explicit roles, mandates, exact shares with no default); the
  declaration turned into DECLARED records and never changed; transcription from a cited document, corrections kept;
  the check never by its recorder; `UNVERIFIED_DEMO` the only value; acceptance and approval held; who reads; the decided
  statement; the holders exactly its owners, never the representative; a change after the decision; two signatures.
  `tap.parties_ready` (helpers) takes the other procedure files' cases through intake.
- **Java:** `CaseRegistrationIT` (two heirs through a representative, to a title signed by two conservators);
  `PermissionMatrixIT` (seven endpoints).
- **Vitest:** `parties.test.tsx`, `DeclarationEditor.test.tsx`.

The corrections of the owner's review (ADR-043 C1 to C5, V35):

The reconsideration of an approved case (ADR-043 step 5b, V36):
- **pgTAP `38_reconsideration.sql`:** the grounds and every refusal of the opening (permission, state, a registered
  title, a CREATION in progress, each independence rule, justification, version, stages); round 1 opened, the earlier
  round unchanged; append-only; one open at a time; registration blocked; the transition and the round refused around
  the function; the reopened stages recorded again and published anew; the separation across rounds; the new approval
  and its registration; a refusal that ends the case; privileges.
- **`db-test.sh`:** two supervisors open the same case's reconsideration at once (ten cases): each exactly once.
- **Java:** `CaseRegistrationIT` (from the upheld objection to a registered title through the API), `ApplicationDomainTest`,
  `PermissionMatrixIT`.
- **Vitest:** `reconsideration.test.tsx`, `reviews/rounds.test.tsx`.
- **pgTAP `37_registration_integrity.sql`:** every rights code, a usufruct with its term signed and in the state; an
  expired identity document, its problem and the exception (every refusal); the conservators' evidence (who reads,
  never a phone or address, the files); the new retention classes and a case hold covering a document added later;
  `STALE_PROPOSAL` after an identity, statement or parcel correction and after the decision's statement changed; a first
  signature refused on a new inscription (`CANONICAL_MISMATCH`); a party tampered with fails verification.
- **`db-test.sh`:** an identity correction races the second signature on ten cases: never both.
- **Java:** `InscriptionCanonicalTest` (bound bytes), `CaseRegistrationIT` (evidence, tampering, a stale proposal
  through the API), `PermissionMatrixIT`, `RetentionIT`.
- **Vitest:** `CaseEvidence.test.tsx`; the exception, the expired document and the term in `parties.test.tsx` and
  `DeclarationEditor.test.tsx`.

The notice of registration and the collection (ADR-042 step 7, V38):
- **pgTAP `35`** (35 more, after its case is registered): who issues the notice and what it prints, checked against the
  register; once per inscription; the applicant's statuses; every refusal of the collection, then a holder in person;
  once per case; append-only; the privileges.
- **`CaseRegistrationIT`:** the notice issued after the registration commits, downloaded and verified as authentic, a
  retry giving the same notice, the collection; with `@MockitoSpyBean KeyService` refusing the issuance key during a
  TRANSFER's last signature, the registration stands, no notice is issued, and retries once custody is back issue one.
- **Vitest:** the applicant's statuses; the procedure panel's retry and both kinds of collection.

After the owner's review of step 7 (21 Nov 2026):
- **pgTAP `35`** (142 in all): the notice's guard runs as its caller and answers whoever may not issue alike; a revoked
  notice is not handed over, its first operation is spent, a new notice names it, once; a holder corrected by a
  CORRECTION is the one handed over; the second officer's confirmation (never the recorder, the number typed must be the
  one recorded), the rejection and the record again, final once confirmed.
- **`CaseRegistrationIT`, `IssuanceIT`:** a revoked notice and a revoked acknowledgment are no longer served (409), the
  revoked notice verifies as revoked by file and number, and a counter officer issues a new one; the confirmation and the
  rejection through the API.
- **e2e `tests/procedures.ts`** (step 8): both procedures from submission to collection, in the browser, with the third
  conservator, the revocation and the new notice, the representative, and key custody withheld by a drill: e2e.sh runs
  `bao-init` with `SNIGF_BAO_DRILL_ISSUANCE=withheld` when the journey asks through `/out`, then without it.

Procedure B's mutation totale (ADR-042 step 6, V37):
- **pgTAP `39_procedure_mutation.sql`:** the transfer declaration; the opening's refusals and the title resolved, never
  changed; the deposit naming a case and its refusals; D45 (a co-owner left out); the verification's record, the duty
  receipt and the conservator's reading of it; D47 after a mortgage, an opposition and a holders' correction; the
  TRANSFER's refusals, content and holders; D46; a stale proposal proposed again; the registered title and its
  history; the applicant's reading; privileges. `tap.transfer_declaration` (helpers).
- **`db-test.sh`:** the case's counter deposit races a notary's deposit on 20 titles (one holds, one in conflict); two
  deposits naming one case on 10 cases (exactly one accepted) (`bench/register_mutation_setup.sql`).
- **Java:** `CaseRegistrationIT` (a sale through the notary's account to a TRANSFER signed twice, through the API),
  `PermissionMatrixIT`, `ApplicantPayloadSchema`.
- **Vitest:** `DeclarationEditor.test.tsx`, `register.test.tsx`, `procedures.test.tsx`, `RegistrationNotice.test.tsx`.

Procedure A's registration (ADR-042 step 5, V34):
- **pgTAP `35`:** a CREATION from an approved case only, never from procedure B or the generic type; every refusal
  of §4 (not approved, an objection open, a second CREATION, a titled parcel or one awaiting another CREATION, a
  conservator who handled the case); the proposal's content and signed bytes; the case checked again at the signature
  (an objection, a handler signing, a parcel corrected); the IMMATRICULATION title; the applicant's reading; no
  objection afterwards; no other origin can be written; the privileges.
- **`db-test.sh`:** on 20 approved cases, a CREATION's signature races an objection at the counter: no round ends with
  both the title registered and the objection received (both take the case's lock); a control case registers alone,
  then refuses an objection.
- **Java:** `CaseRegistrationIT` (a procedure A case from submission to a signed IMMATRICULATION title that verifies,
  with the refusals through the API; a generic case refused); `InscriptionCanonicalTest` (the case appended to the
  signed bytes, every other inscription's unchanged); `PermissionMatrixIT` (two more endpoints).
- **Vitest:** `register.test.tsx` ("Approved, to register" and the proposal form), `RegistrationNotice.test.tsx`.

Professional accounts (ADR-041, [guide](../guides/professional-accounts.md)):

- **pgTAP:**
  - `24`: the account type and profile, and every staff function false for a professional;
  - `25`: every lifecycle transition and its four-eyes rule, two keys before an activation, expiry;
  - `26`: every forbidden permission and special grant refused for a professional;
  - `27`: deposits under the V21 rules, no lock from a refused deposit, the holder rule and offices;
  - `28`: what a notary sees of their deposit's conflict (D17): an allow-list of columns, both sides,
    nothing of the other deposit, no conflict decision's reason;
  - `29`: the directory's search folding (D20): case, accents and ligatures, wildcards kept;
  - `30`: replacing a document needs a second person (D19): the immediate replacement refused, who may
    ask and see, who never decides, the transfer refused while one is pending, rejected and withdrawn
    files kept, the approval adding a document under the title's lock and invalidating the bytes signed
    before it, no `UPDATE` or `DELETE`, no evidence replacement path; the application document guard
    (one version per document the latest information request names, by an officer who never uploaded it);
  - `31`: retention and holds (D18): no period and no schedule, the schedule `CHECK`, every covered
    record's class set by the database, a hold placed by one and released by two, `record_disposal_allowed`
    false without a schedule and, separately, under a hold, no delete path, who reads.
- **`db-test.sh`:** conservators and a notary's account race deposits on one title, leaving exactly
  one holding; on 20 titles, a replacement's approval races a transfer's signature, and no round ends
  with both, nor with a transfer signed over bytes that are no longer the deposit's.
- **Integration tests:**
  - `ProfessionalSignInIT`: two keys like staff, and applicants still password-only;
  - `ProfessionalLifecycleIT`: the transitions and refusals, and the evidence audited; the directory
    (D20): newest first with a tie broken by the id, pages and the total, each filter, the search
    (case, accents, `%` and `_` literal), every bound refused with `422`, outsiders refused. Its
    directory requests are sent as a `URI`, because MockMvc's `get(String)` would encode `%` again;
    the dashboard's counts (D21): the fields per role, one's own requests not counted, decided and
    expired requests never counted, outsiders refused;
  - `ProfessionalPermissionsIT`: the computed roles, and a suspension effective at the next request;
  - `ProfessionalDepositIT`: the lookup and its throttling, valid and refused deposits, retries and
    duplicates, isolation, withdrawal; the fields of one's own deposit against an allow-list, a
    conflict seen from both sides, and `withdrawnDuringConflict` in the audit trail; a notary's
    replacement request, approved by a conservator, withdrawn, never decided by the notary, no
    conservator named;
  - `RegisterIT`: a conservator's replacement request, refused to its requester and to a conservator
    elsewhere, rejected, withdrawn, approved by another; the transfer refused while pending, then
    registered and verified; every request's file kept;
  - `CompletenessIT`, `TrackingIT`: an information request names the document it asks to be replaced;
    one replacement per named document; the version records the request;
  - `RetentionIT`: who reads retention data; a hold placed by one and released by two; refusals and
    reads audited; nothing deleted.
- **`PermissionMatrixIT`:** the professionals are refused on every staff endpoint, and the notary
  reaches exactly its own (eleven endpoints); the retention endpoints by their permission.
- **Browser:** `professionals.test.tsx`, `dashboard/dashboard.test.tsx`, `register.test.tsx`,
  `CaseDetailPage.test.tsx` and `retention/retention.test.tsx` (Vitest), and the acceptance journeys in
  `e2e/tests/professionals.ts` (a hold placed and released by two administrators), `register.ts` (a
  replacement approved by a second conservator) and `applications.ts` (a named replacement).

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request, with the same scripts and
images as local development. Every action is pinned to a commit SHA (a tag can be moved);
the version is in a comment, and a newer version is adopted only once it is two weeks old.

| Job | Runs | Fails when |
| --- | --- | --- |
| `backend` | `./mvnw verify`: unit and integration tests (Testcontainers PostGIS), architecture, permission matrix and documentation checks | any test fails |
| `frontend` | `npm ci`, `npm run lint` (oxlint + structure check), `npm test` (Vitest), `npm run build` (type-check + build) | lint, a structure rule, a test, a type error or the build fails |
| `stack` | `dev-setup.sh`, pgTAP, `docker compose up --wait` and the smoke test (every migration applied, page served, API answers 401), security and segmentation probes, `e2e.sh` (which builds the map tools and installs synthetic imagery), gitleaks | any of them fails; the e2e report and traces are uploaded as the `e2e-report` artifact (7 days) |

Commits and pull requests are made by the project owner; a change that adds a suite, a
script or a tool updates this workflow in the same change.

## How the integration tests work

`PostgisDatabase` starts one PostGIS container per JVM:

- from the same image digest and port as `compose.yml`;
- `01-roles.sql` runs as superuser;
- the migrations run as `snigf_migrator`;
- the application connects as `snigf_app`;
- passwords are random per run.

Tests run under the `test` profile, which allows plain TCP and in-memory keys. Transport
and key custody are covered by the probes and the startup self-test instead.

The integration tests never read the developer's `.env`: failsafe sets `SNIGF_ENV_FILE` to a
file that does not exist, as on the CI runner, which has no `.env`. Every value that
`application.yaml` takes from a `${SNIGF_...}` setting must therefore be set in
`application-test.yaml`. A new setting without a test value fails locally with "is not a valid
..." or "Could not resolve placeholder", not only in CI.

The database is shared by every test in the run, so:

- every integration test class extends `PostgisIntegrationTest`, so they share one
  application context (the test profile's in-memory keys are per context: checkpoints
  signed in one context fail verification in another);
- tests use positions and rows they created themselves;
- tampering tests (`AuditChainIT`) use `superuserConnection()` in a transaction they roll
  back, or restore what they changed in a `finally` block;
- never assume an empty table, and never depend on test order.

## Writing a test

- **Domain rule:** a unit test with an in-memory repository (see `InMemoryChain`). No
  Spring.
- **Adapter or transaction behaviour:** an `*IT` extending the module's integration base
  (`AuditIntegrationTest`).
- **Refusals:** assert the reason (message or code), and keep a positive control next to
  it. A test that passes because something unrelated failed is worse than no test.
- **A new security guarantee:** add a probe check for the running stack, with its reason
  and a control.
- **A database rule:** a pgTAP test in `backend/src/test/sql/t/NN_name.sql`. Change to a
  path without the schema to test what other roles see; keep `tap` on the path.
- **Prove it can fail:** break the code under test once and watch the test fail. V4's
  test was checked by removing V4.
