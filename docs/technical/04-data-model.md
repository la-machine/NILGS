# 4. Data model

*Copyright (c) 2026 FLYT. Author: Pythagore.*

## Database, schema, roles

One database, `snigf`, with one application schema, `snigf`. PostGIS lives in `public`.
`infra/db/init/01-roles.sql` runs once as superuser on an empty volume. It is called by
`infra/db/docker-init-roles.sh` with passwords read from secrets.

| Role | Logs in | Owns / may | Used by |
| --- | --- | --- | --- |
| `postgres` (superuser) | local socket only, as the `postgres` OS user (`peer`) | everything | operators, never the application |
| `snigf_migrator` | TLS + certificate CN `snigf_migrator` + password | owns schema `snigf`; runs DDL | `migrate` service only, at deploy time |
| `snigf_app` | TLS + certificate CN `snigf_app` + password | per-table and per-column grants; READ COMMITTED by default | `app` |
| `snigf_auditor` | TLS + certificate + password | SELECT on audit tables; `audit_verify_chain` | auditors |

`REVOKE CREATE ON SCHEMA public FROM PUBLIC` and
`REVOKE CONNECT ON DATABASE FROM PUBLIC`: nobody creates objects or connects by default.

## Migrations

Flyway, in `backend/src/main/resources/db/migration`, applied in order by `migrate` as
`snigf_migrator`. **An applied migration is never edited**; Flyway rejects a changed
checksum. A change is a new migration.

| Migration | Content |
| --- | --- |
| `V1__identity.sql` | `reject_modification()` guard; `office`, `app_user`, `mfa_recovery_code`, `role_assignment` (no self-grant, office scope, revocation rules), `idempotency_record`; grants |
| `V2__parcel.sql` | `reference_counter` and `next_reference_number()`; `parcel` and append-only `parcel_version` (gapless version numbers, current pointer only moves forward); geometry type `geometry_check_result` and `normalize_parcel_geometry()` (CRS, GeoJSON, type, validity, bounds, vertex limit, transformation to EPSG:4326) |
| `V3__audit.sql` | `audit_event` (hash chain assigned by trigger under an advisory lock), `audit_field()`, `audit_canonical()`, `audit_event_chain()`, append-only triggers, `audit_checkpoint`, `audit_verify_chain()`; grants |
| `V4__function_search_path.sql` | Pins `search_path = pg_catalog, snigf, public, pg_temp` on every function of the schema |
| `V5__sessions.sql` | Spring Session JDBC tables `spring_session` and `spring_session_attributes` (ADR-004); the application role alone may read and write them |
| `V6__webauthn.sql` | WebAuthn tables `user_entities` (one per account, the generated `app_user_id` is a foreign key) and `user_credentials` (public keys, labelled); replaces V1's TOTP-only enrolment check with the trigger `app_user_mfa_enrolment_guard` (an account is enrolled only with a credential or a TOTP secret) |
| `V7__roles_and_special_grants.sql` | Permission catalogue `permission` (33 rows, administration never delegable); `role_definition` and `role_permission` with the nine baseline roles seeded as immutable system roles (trigger `role_definition_guard`); scopes checked against the catalogue (`role_permission_scope_allowed`); `role_assignment.role` becomes a foreign key to `role_definition`, retired roles cannot be assigned (`role_assignment_active_role`); four-eyes `role_change_request` (one open request per role); `permission_grant` (special grants: four-eyes, never self-requested or self-revoked, end date in the future, 1 to 100000 uses, only delegable permissions); grants |
| `V8__approval_workflow_enforced.sql` | The approval workflow enforced by the database (ADR-026): permissions `admin.assignment.read` and `admin.assignment.approve` (SYSTEM_ADMIN) and `audit.chain.verify` for SUPERVISOR; helpers `holds_permission()`, `mixes_duties()`, `require_permission()`, `require_staff()`, `require_fresh()`, `is_superuser()`; table `role_assignment_request`, whose approval creates the assignment; `role_assignment.request_id`, and a non-self-registration assignment only for an approved request (superuser excepted: bootstrap); revocation only by a holder of `admin.role.revoke`; role change requests applied by the database on approval (`role_change_request_apply`, SECURITY DEFINER) and `snigf_app` loses every write on `role_definition` and `role_permission`; special grants inserted only PENDING, allowed status transitions only, uses moving one at a time; every request: created PENDING at the database time, decided by a holder of the approval permission who is neither requester nor beneficiary, at most 30 days old |
| `V9__checkpoint_once_per_position.sql` | One checkpoint per chain position (`ux_audit_checkpoint_position`), decision D5: a checkpoint is never replaced |
| `V10__supervised_reset_and_key_removal.sql` | ADR-028: permission `identity.reset.confirm` (business, office, not delegable) for SUPERVISOR; `holds_permission_at()`; the last key of an enrolled account cannot be deleted (`user_credentials_keep_last`); table `mfa_reset_request` (asked by a holder of `admin.mfa.reset`, confirmed by a holder of `identity.reset.confirm` at an office of the person, three different people, the identity check recorded); a confirmation performs the reset (`mfa_reset_request_apply`, SECURITY DEFINER); only that reset or the superuser clears an enrolment (`app_user_enrolment_cleared_by_reset`) |
| `V11__conflict_detection.sql` | ADR-030 (MVP-04): `conflict_policy` (one row: minimum overlap m², duplicate share; the application applies its settings at startup); `conflict_alert` (type, both parcels and compared versions, intersection area, both shares, intersection geometry or normalised reference, the version that raised it, status OPEN / RESOLVED / SUPERSEDED, resolution, optimistic lock; one open per pair and type); `normalize_external_reference()`; detection on every `parcel_version` insert (`parcel_version_detect_conflicts`, SECURITY DEFINER, advisory lock, supersedes the parcel's open alerts, then `raise_conflicts_for_version`); guard on updates (evidence immutable, only open alerts move, resolver entitled and author of neither version, note ≥ 10); no delete; existing parcels checked once |
| `V12__alert_resolution.sql` | ADR-031 (E-11): `holds_grant_at()` (an approved special grant in force, at the office or everywhere); `conflict_alert_guard()` replaced so a resolver may hold `alert.resolve` by role or by such a grant at either parcel's office (the author rule still first); resolution note at most 2000 characters |
| `V13__applications.sql` | ADR-032 (MVP-02): `current_actor()` (the actor the application names per transaction); `application_type` (DEMO catalogue, one row per version, insert-only, versions follow each other, DEMO in both names); `application` (owner, type version, nine states, parcel and office from submission, form data as JSON, optimistic lock; reference only once submitted); `application_transition` (written by the database on every state change, append-only); guard (draft first, owner and reference immutable, legal moves only, submit and withdraw by the owner, active parcel of the office, frozen once submitted); only drafts deleted; row-level security: the owner, or staff holding `application.read` at the office |
| `V14__documents.sql` | ADR-033 (E-13): `document` (one per application and category); `document_version` (random storage key, SHA-256, size, detected type PDF/JPEG/PNG, display name never a path, status, numbered by the database, never updated); guards (only the owner, only to their draft, only a category of its type version, under their own name); deleted only with the draft; `document_storage_keys_known()` for the cleanup; row-level security following the application's |
| `V15__completeness.sql` | ADR-034 (MVP-03): `holds_at()` (role or special grant at an office); `application_office_code()` (for permission checks); `application_missing_items()` (the automatic check, one function for screens, service and guards); `completeness_record` (append-only: automatic results, acceptances, information requests with categories and message, responses; what was missing filled in by the database); the application guard replaced (every move needs its record; the automatic check the only move without a person; review and decision moves need their permission at the office; withdrawal by the applicant); `application_transition.actor_id` nullable for the automatic check only; `document_accepted()` replaced (during a request, only the categories asked for); staff of the office move the state of its applications (`application_handle` policy) |
| `V16__review_and_decision.sql` | ADR-035 (MVP-05): `holds_assignable()` (a permission at scope ASSIGNED through a role at the office); `case_assignment` (claim by self, one per case and stage, append-only); `case_assignee()`, `case_visible_to_assignee()`; `review_step` (recommendations with findings, returns with reasons, 10 to 4000 characters, append-only); `decision` (one per application, APPROVED or REFUSED, grounds, 1 to 50 cited stored versions, the recommendation it follows, `simulated` always true); `application_open_alerts()`; guards (separation of duties: whoever recommended never claims the decision nor decides; never the applicant; the open-alert check last); the application guard replaced (review and decision moves need their record by the person assigned); row-level policies `application_assigned_read`, `application_assigned_handle`; the review hidden from the applicant |
| `V17__tracking_and_workload.sql` | ADR-036 (MVP-06): no table; `office_stays()` (every stay of an office's applications in a state, from `application_transition` only, `lead()` over its moves; not granted to the application); `workload_office()` (the office when the actor holds `report.workload` there, role or special grant); `workload_target()` (a target in seconds from the settings, none when zero or not a number); `workload_counts()`, `workload_open_cases()` (since, waited, target, overdue, who holds the case), `workload_completed_stays()` (count, average, median, longest, over target since a date), all `SECURITY DEFINER`, returning nothing for an office the actor may not read |
| `V18__payments.sql` | ADR-037 (MVP-08), **simulated payment, no real money moves**: `payment_policy` (one row: the gate before acceptance, the only approved provider `DEMO_SIMULATOR`; `payment_policy_apply()`); `fee_schedule` (DEMO fees per type in XAF, versions that never overlap, closed once, never edited or deleted; `fee_in_force()`); `payment_request` (DEMO-PAY reference, amount and currency copied from the fee in force at submission by the guard, `expires_at` 1 minute to 7 days after creation, one `PENDING` or `PAID` per application, status changed only in the functions below: never `PAID` past its expiry, never `EXPIRED` before it, final once settled; row-level security through the application's visibility); `payment_record` (every authenticated provider report, append-only, one per provider transaction id, with the database's outcome and `exception`); `payment_exception_resolution` (the finance officer's closing of an exception, append-only, `payment.reconcile`, never on their own application); `payment_callback_apply()` (decides a report under a lock on the request: matched, failed, amount mismatch, unmatched reference, after expiry, already settled, no effect; duplicates by transaction id change nothing); `payment_expire_due()`; `payment_blocks_acceptance()` and the trigger `completeness_payment_guard` (`55000` on an unpaid `COMPLETE` record); the finance views `payment_requests_for_finance()`, `payment_exceptions_for_finance()`, `payment_finance_summary()` and `payment_exception_resolve()`, gated on `payment.reconcile`; all `SECURITY DEFINER` |
| `V20__document_issuance.sql` | ADR-039 (Slice 1), **DEMO acknowledgment only**: the permissions `document.issued.manage` and `document.incident.review` and the role DOCUMENT_OFFICER; `holds_everywhere()`; `issued_document` (the registry: a random `SNIGF-` number, type, template version, a unique operation key, the application and its reference, office, holder, issuance time within a minute of now, what was printed, SHA-256 of the exact PDF, manifest, signature and key version, `demo` forced true, status and its reason, who changed it, supersedes or superseded by; guard: issued VALID, what was issued never changes, a status leaves VALID once by a manage holder who is not the holder, a superseded document names its replacement, a re-issue replaces a valid document of the same subject and holder; never deleted); `issued_document_artifact` (the exact PDF, matching the registered SHA-256, append-only); `document_verification` (every public verification, append-only, readable by reviewers only); `verification_incident` (altered, fabricated or registry-integrity incidents, resolved once with a note by a reviewer who is not the holder); `issued_document_evidence()` (`SECURITY DEFINER`: the minimal record by number or by SHA-256, with the replacement's number); `audit_subjects()` replaced to map issued documents and incidents to their application; row-level security following the application |
| `V21__land_register.sql` | ADR-040 (Slice 2), **DEMO only**: the permissions `register.*` and the role CONSERVATOR; the register's tables, append-only with guards; canonical encoding and state derivation; every write through a `SECURITY DEFINER` function (refusals are SQLSTATE `RG001`); `audit_subjects()` extended with `LAND_TITLE`; row-level security by conservation |
| `V22__deposit_documents.sql` | ADR-040 §4.7: `deposit_document` and its function, append-only; a `TRANSFER`'s canonical bytes name its deposit's documents; `document_storage_keys_known` and `audit_subjects()` extended |
| `V23__professional_accounts.sql` | ADR-041 step 1: the `PROFESSIONAL` account type and `professional_profile` (profession, synthetic credential, status). An account never becomes or stops being professional; the application cannot write a profile yet; the staff permission functions are unchanged, so they refuse a professional |
| `V24__professional_lifecycle.sql` | ADR-041 step 2: the `admin.professional.*` permissions (SYSTEM_ADMIN); verification and its evidence, requests decided by a second administrator, offices, history; every write through a `SECURITY DEFINER` function (refusals are SQLSTATE `PR001`); a reset may target a professional and is confirmed by a supervisor of their office; the orphan cleanup knows the evidence |
| `V25__professional_permissions.sql` | ADR-041 step 3: `permission.professional` and `role_definition.professional`; the four `register.deposit.*` permissions; NOTARY (holding them) and SWORN_SURVEYOR (none), never assignable; triggers refusing professional permissions in other roles, staff permissions in professional roles, and any assignment or assignment request of a professional role; `holds_professional_at` and `professional_grants` |
| `V26__professional_deposits.sql` | ADR-041 step 4: `pending_transaction.submitted_by_account` and `submitted_capacity`, with a `CHECK` tying `received_by` to `COUNTER` and the account to `PROFESSIONAL_ACCOUNT`; `transaction_deposit_professional` (the transaction and its documents together, a `DEED` required, duplicates refused); `professional_title_lookup`; `professional_deposits` and `professional_deposit_documents`; `transaction_close` and `deposit_document_add` replaced with the professional's branch for their own deposits |
| `V27__professional_conflict_visibility.sql` | ADR-041 D17 (step 10): `professional_deposits` replaced; the professional reads their own deposit's real status, `conflict` (`NONE`, `UNDER_REVIEW`, `RESOLVED`, from either side of a conflict), `review_due_at` while open and `action_required`; columns listed one by one; a conflict decision's reason is no longer shown |
| `V28__search_fold.sql` | ADR-041 D20 (step 11): `search_fold(text)`, immutable, lower-cases and maps accented Latin letters to their base letter, for the professional directory's search, which compares with `position()` so `%` and `_` are ordinary characters |
| `V29__document_replacement.sql` | ADR-041 D19 (step 13): `deposit_document_replacement` and its `_request`, `_decide` (another conservator holding `register.confirm`, never the requester or a professional, under the title's lock) and `_withdraw` functions; `deposit_document_add` refuses an immediate replacement (`REPLACEMENT_APPROVAL_REQUIRED`); `register_apply` refuses a transfer while a replacement of its deposit is pending (`REPLACEMENT_PENDING`); `professional_deposit_replacements` and `professional_replacement_file` for the professional's own deposit; `completeness_replacement` (an information request names each document it asks to be replaced, by its officer, with a reason) and `document_version.replacement_id`, set by the guard, one version per named document; the orphan cleanup keeps every request's file |
| `V30__retention_and_holds.sql` | ADR-041 D18 (step 14): `retention_class` (no period; no schedule until one is approved, `standing` then reads `NO_APPROVED_SCHEDULE_KEPT`), the class on every piece of evidence, deposit document and replacement file, set by the database; `legal_hold` and `legal_hold_release` (placed by one, released by two); `record_disposal_allowed()`, false without a schedule and false under a hold; `record_retention()`; the permissions `records.retention.read`, `records.hold.place`, `records.hold.release` |
| `V31__procedure_catalogue.sql` | ADR-042 step 2 (D23, D26): `procedure_stage`, the stage catalogue of procedures A and B (rank, prerequisite, the recorder's permission), append-only; `application_procedure_problems()` and a trigger refusing a type version whose `requirements.procedure` names unknown stages, stages of the other procedure, repeats, disorder, a missing prerequisite or the wrong register act; `application_procedure()`; seven `procedure.*` permissions (only `procedure.commission.report` delegable) and the baseline role `COMMISSION_SECRETARY` |
| `V32__procedure_stage_records.sql` | ADR-042 step 3: `procedure_stage_record` (append-only; a correction names the latest record and says why, one linear chain per case and stage) and `procedure_stage_file` (retention class `PROCEDURE_STAGE_EVIDENCE`, kept by the orphan cleanup); `procedure_stage_record_add()`, the only writer (SQLSTATE `PC001` with the reason); `procedure_gate_problems()` and the gate triggers on `review_step` (approval recommended) and `decision` (approved), a refusal never gated; `case_assignment_procedure_separation` (a stage officer never claims the case); `procedure_readable`, `procedure_may_record`, `procedure_queue`, `application_stage_progress` (the applicant's statuses and dates) |
| `V33__procedure_publication_and_objections.sql` | ADR-042 step 4: `procedure_notice` (the notice a publication opens: public number, parcel and locality, office, period from the setting, bounded; a corrected publication names the notice it replaces), `procedure_objection` (received at the counter for a named DEMO objector, late after the period, a retry key; identity columns not granted to the application), `procedure_objection_decision` (once, `UPHELD` naming the stages to examine again or `DISMISSED`, with grounds), `procedure_objection_file` (retention class `PROCEDURE_OBJECTION_EVIDENCE`); `procedure_objection_add()`, `procedure_objection_decide()` and `procedure_objection_decider_problem()`; the stage status (`procedure_stage_problems`, `procedure_stage_status`: `IN_PROGRESS`, `OUTDATED`), the gate replaced (period open, objection open, stage to examine again, publication older than a stage), `OBJECTION_OPEN` on every recommendation and decision; `procedure_registration_problems()` for V34; `procedure_objections()` (never the identity), `procedure_objector_identity()` (one objection, objection officers only, D30), `application_procedure_instructions()` (the applicant's stages to carry out again and action, D34), `procedure_objection_queue()`, `procedure_public_notices()`; the stage writer, queue, `procedure_may_record` and the claim's separation replaced |
| `V34__procedure_registration.sql` | ADR-042 step 5: `inscription.application_id` (the approved case a CREATION is proposed from; a CREATION only, never changed, one in progress or registered per case) and `land_title.application_id` (unique); `ck_land_title_origin` replaces `ck_land_title_synthetic_only` (`SYNTHETIC_DEMO` without a case, `IMMATRICULATION` with one); `register_case_problems()` and `register_case_handler()`; `register_propose_from_case()` (parcel, area, authority and evidence from the case, the applicant the sole holder); `register_apply()` replaced (the case checked again at the signature, the IMMATRICULATION title); `inscription_canonical()` appends the case; `register_case_queue()` ("Approved, to register"), `application_registration()` (the title's number, for the applicant); no objection once registered (`CASE_REGISTERED`); `audit_subjects()` replaced (an inscription or title from a case also has the case as subject) |
| `V35__case_parties_and_ownership.sql` | ADR-043 step 5a: `application.declaration` (capacity, persons, roles, shares, mandates, checked by `case_declaration_problems()` as the applicant goes and at submission, then turned into DECLARED records); `case_person`, `case_role`, `case_person_identity`, `case_ownership_statement` and `case_ownership_share`, `case_mandate` and `case_mandate_subject`, `case_party_file` (retention class by purpose: `CASE_IDENTITY_DOCUMENT`, `CASE_MANDATE`, `CASE_OWNERSHIP_EVIDENCE`), `case_party_check`, all append-only, every version `UNVERIFIED_DEMO`; `case_identity_record()`, `case_ownership_record()`, `case_mandate_record()`, `case_party_check_record()` (never by the recorder), `case_party_file_add()`; `case_party_problems()` holding acceptance and approval; `decision.ownership_statement_id`; `register_propose_from_case(uuid, text)` building the holders from the decided statement (`register_party.source_identity_id`), refused when anything changed since the decision; `inscription_dual_control()` and `register_register` / `register_request_confirmation` replaced: two signatures for a CREATION from a case; `register_case_handler()` and `register_case_queue()` (with the owners) replaced; `application_parties()`, `case_party_readable()`, `case_party_status()`; permissions `application.party.record`, `application.party.check`. Owner's review (ADR-043 C1 to C5): `holder_rights_problem()` (sole ownership, co-ownership, usufruct and bare ownership, `PARTIAL_DISMEMBERMENT_NOT_SUPPORTED`) behind `holder_shares_total_one`, the declaration, `case_ownership_record` and `register_propose` (replaced); `usufruct_term` / `usufruct_until` on `case_ownership_share` and `inscription_holder`, in `title_state`; `case_person_identity.valid_until` and `expired_at_transcription`; `case_party_exception` and `case_party_exception_record()` (policy `DEMO_EXPIRED_IDENTITY_DOCUMENT`), `IDENTITY_DOCUMENT_EXPIRED` in `case_party_problems`; permission `application.party.exception`; retention classes `CASE_IDENTITY_DOCUMENT`, `CASE_MANDATE`, `CASE_OWNERSHIP_EVIDENCE`, `APPLICATION_IDENTITY_DOCUMENT`, `APPLICATION_OWNERSHIP_EVIDENCE`, `APPLICATION_SUPPORTING_DOCUMENT`, `document_category_retention`, `document_version.retention_class`, hold kinds `CASE` (documents added later included, `record_case_of()`), `APPLICATION_DOCUMENT`, `CASE_PARTY_FILE`, `PROCEDURE_STAGE_FILE`, `PROCEDURE_OBJECTION_FILE`, `record_holds` / `record_retention` / `legal_hold_place` replaced; `inscription.decision_id`, `ownership_statement_id`, `ownership_statement_version`, `binds_parties`, `register_party.source_identity_version`, `inscription_canonical` replaced (decision, statement, terms, parties bound), `register_case_proposal_stale()` and `STALE_PROPOSAL` in `register_case_problems`; `register_case_evidence()` and `register_case_evidence_file()` for the conservators |
| `V37__procedure_mutation.sql` | ADR-042 step 6 (D45 to D47; ADR-043 D36, D37): procedure B's declaration (`case_declaration_problems(jsonb, text)`, transferors and transferees, `case_owner_role()`); `application.title_id`, resolved at submission by `application_title_resolve()` and never changed; `transaction_deposit()` and `transaction_deposit_professional()` take a case reference (`deposit_case_resolve()`, one open deposit per case, `ux_pending_transaction_case_open`); `TITLE_VERIFICATION` (`case_transferor_match()`) and `DUTIES_EVIDENCE` in `procedure_stage_record_add()` and the gate (`title_holder_rights()`, `title_blocked()`); `register_propose_transfer_from_case()`, `register_transfer_case_problems()`, `inscription_case_transfer_guard()` (`DEPOSIT_OF_A_CASE`, `CASE_DEPOSIT_MISMATCH`), two signatures for a TRANSFER from a case; `register_case_queue()`, `register_case_evidence()` and `application_registration()` (with `kind`) for transfers; `procedure_case_header()` and `procedure_case_deposit()` for the procedure's readers; `audit_subjects()` puts a deposit naming a case on the case's timeline. pgTAP `39` |
| `V38__procedure_notice_and_delivery.sql` | ADR-042 step 7 (§6, D25, D27) and its review: `DEMO_REGISTRATION_NOTICE` in `issued_document` (`case_registered_inscription()`, `inscription_current_holders()` (the latest registered CORRECTION's holders), `registration_notice_issuer()`, `registration_notice_facts()`; `issued_document_notice_guard`, an ordinary trigger under row-level security whose only read beyond it is `registration_notice_expected()`, refusing alike whoever may not issue; one valid notice per case, a new one after a revocation or cancellation naming it, `REGISTRATION_NOTICE:<inscription>:AFTER:<notice>`; the V20 issuance policy narrowed to the acknowledgment, the issuers' insert and read policies); `procedure_delivery`, append-only, recorded through `procedure_delivery_record()` (`procedure_delivery_problem()`, `case_registration_notice()`, `case_delivery()`); `procedure_delivery_review`, append-only, a second counter officer's confirmation (typing the identity presented) or either officer's rejection, through `procedure_delivery_confirm()` and `procedure_delivery_reject()` (`procedure_delivery_review_problem()`), one confirmation per case; `procedure_case_collection()`; `application_registration()` with the notice and the confirmed collection; `audit_subjects` for `PROCEDURE_DELIVERY` | ADR-042 |
| `V39__person_names_without_demo.sql` | Owner's decision of 28 Nov 2026 (ADR-043 note): a person's name is written as the person is called. The name constraints of `case_person_identity`, `procedure_objection` and `register_party` keep their length only; `case_declaration_problems` (both), `case_identity_record`, `procedure_objection_add` and `transaction_deposit_professional` are replaced with only the name's DEMO condition taken out, and the deposit no longer prefixes "DEMO " to the applicant's name. Identity numbers still contain DEMO |
| `V36__reconsideration_rounds.sql` | ADR-043 step 5b (D41, D42): review rounds: `application.review_round`; `round` on `case_assignment`, `review_step` and `decision`, set by `case_round_guard()`; one assignment per stage and round (`ux_case_assignment_stage`), one decision per round (`ux_decision_round`); `case_decision_current()` (the latest round's), read by `procedure_registration_problems`, `register_case_problems`, `register_case_proposal_stale`, `register_propose_from_case`, `register_case_queue` and `register_case_evidence` (replaced); `case_assignee()` and `case_visible_to_assignee()` replaced for the current round, `workload_open_cases` too; `case_ever_assigned()`: whoever was assigned in any round never records a stage of the case, receives or decides one of its objections (`procedure_stage_record_add`, `procedure_objection_add`, `procedure_objection_decider_problem`, `procedure_queue`, `procedure_may_record`, `procedure_may_record_objection` replaced); a decision authority who decided an earlier round never decides again (`EARLIER_DECIDER_CANNOT_DECIDE`), whoever opened a reconsideration never reviews or decides it (`RECONSIDERATION_OPENER_CANNOT_REVIEW`), a decision follows a recommendation of its round; `case_reconsideration` (append-only) and `case_reconsideration_grounds()`, `procedure_reconsider_problem()`, `procedure_reconsider()` (the one new transition, APPROVED to UNDER_REVIEW; `application_transition_legal` and `application_guard` replaced), `RECONSIDERATION_PENDING:<stage>` in `procedure_stage_problems`; `procedure_reconsiderations()` (staff), `application_reconsideration()` (the applicant); permission `procedure.case.reopen` |
| `V19__audit_subjects.sql` | ADR-038 (E-18), implementing ADR-027: `audit_event.subjects` (JSON array, GIN index): what an event is about, found by the insert trigger with `audit_subjects()` (`SECURITY DEFINER`) from the record in the same transaction, never from the caller: an application (also for its document versions, payment requests and matched provider reports), a parcel, or both parcels of an alert, each with its office at that moment (none for a draft); `audit_canonical()` encodes such an event `snigf-audit-v2` with the subjects hashed, and keeps `snigf-audit-v1` unchanged for every event without them (no backfill); `audit_readable()`: `audit.event.search` everywhere, or at the office of one of the event's subjects |

Every new function must carry the same `SET search_path`. pgTAP test `06` enforces it.
V7's constraints and triggers are tested by pgTAP test `09`, V8's approval workflow by test `10`,
the checkpoint rules (V3, V9) by test `11`, the supervised reset and key removal (V10) by test `12`,
overlap and duplicate detection (V11, the Baseline's fixture set) by test `13`, resolution by a special-grant
holder and the note bound (V12) by test `14`, applications under row-level security (V13) by test `15`, documents (V14) by test `16`, the completeness review (V15) by test `17`, the land register (V21) by test `23` and the concurrent-deposit run, professional accounts (V23) by test `24`, their lifecycle (V24) by test `25`, their permissions (V25) by test `26`, their deposits (V26) by test `27` and the concurrent-deposit run, what they see of a conflict (V27) by test `28`, the directory's search folding (V28) by test `29`, document replacement with a second person (V29) by test `30` and the approval-against-signature race, retention and legal holds (V30) by test `31`, review and simulated decision (V16) by test `18`, the tracking and workload functions (V17) by test `19`, simulated payment and reconciliation (V18) by test `20`, audit subjects (V19) by test `21`, issued documents and verification (V20) by test `22`.

## Tables

| Table | Purpose | Mutability for `snigf_app` |
| --- | --- | --- |
| `office` | Demo offices (`is_demo` must be true until gate G1) | SELECT |
| `app_user` | Accounts: email, display name, password hash, account type, MFA fields, lockout counters | SELECT, INSERT, UPDATE of listed columns |
| `mfa_recovery_code` | One-use recovery codes (hashed) | SELECT, INSERT, UPDATE `used_at`, `invalidated_at` |
| `role_assignment` | Role grants with office scope and reasons; revocation is final; `request_id` names the approved request (V8) | SELECT, INSERT (only the self-registration role, or for an approved request), UPDATE of revocation columns (by a holder of `admin.role.revoke`) |
| `idempotency_record` | Responses replayed for a repeated `Idempotency-Key` | SELECT, INSERT, DELETE |
| `reference_counter` | Counter per (prefix, office, year) | SELECT, INSERT, UPDATE (used by `next_reference_number()`) |
| `parcel` | Stable parcel identity and current version pointer | SELECT, INSERT, UPDATE of `status`, `current_version_no`, `version`; never DELETE |
| `parcel_version` | Immutable geometry history | INSERT, SELECT |
| `audit_event` | Hash-chained audit events | SELECT, INSERT only |
| `audit_checkpoint` | Database copy of signed checkpoints | SELECT, INSERT only |
| `spring_session` | Server-side sessions: id (the cookie value), times, `principal_name` (the user id, indexed so all of a user's sessions can be revoked) | SELECT, INSERT, UPDATE, DELETE; the auditor has no access |
| `user_entities` | WebAuthn user handle per account; `name` is the account id, never the e-mail | SELECT, INSERT, UPDATE, DELETE; the auditor has no access |
| `user_credentials` | Registered authenticators: credential id, public key (COSE), signature counter, flags, label, created and last-used times; never a private key | SELECT, INSERT, UPDATE, DELETE (never the last key of an enrolled account, V10); the auditor has no access |
| `permission` | The permission catalogue: code, family (ADMINISTRATION, AUDIT, BUSINESS), delegable, allowed scopes, descriptions. Must equal `Permission.java` (`PermissionCatalogueCheck`) | SELECT |
| `role_definition` | Roles: code, names, description, `system` (baseline, immutable), `assignable`, `status` ACTIVE or RETIRED (retired roles stay for history), `version` | SELECT only: changes are applied by the database when a role change request is approved (V8) |
| `role_permission` | Permission and scope per role | SELECT only (V8) |
| `conflict_policy` | The detection thresholds (one row) | SELECT, UPDATE of the thresholds |
| `conflict_alert` | Overlap and duplicate alerts between two exact parcel versions, with their evidence (V11) | SELECT; UPDATE of resolution columns only (guarded); never INSERT or DELETE: alerts are raised by the database |
| `application_type` | The application type catalogue: one row per version (fields, document categories and, for a procedure's type, its procedure, as JSON; the procedure checked on insert, V31) | SELECT, INSERT (a new version only); never UPDATE or DELETE |
| `application` | Applications: owner, type version, state, parcel, office, form, reference once submitted (V13), its current review round (`review_round`, V36: 0, then one per reconsideration). **Row-level security:** visible only to its owner or to staff holding `application.read` at its office, for the actor named in the transaction | SELECT, INSERT, DELETE (drafts), UPDATE of form and state columns, all under row-level security and the guard |
| `application_transition` | Every state change of an application: from, to, actor, reason, time | SELECT only (through its application's visibility); written by the database |
| `document` | A supporting document of an application, one per category of its type | SELECT, INSERT (owner, draft, category of the type), under row-level security |
| `document_version` | Each file uploaded for a document: storage key, SHA-256, size, detected type, display name, status | SELECT, INSERT (owner, draft), under row-level security; never UPDATE or DELETE (gone only with a deleted draft) |
| `completeness_record` | Each step of the completeness review: kind, what was missing then (computed by the database), categories requested, message, actor, time | SELECT, INSERT (guarded: who may write which kind), under row-level security; never UPDATE or DELETE |
| `case_assignment` | Who works on a case at a stage (`REVIEW`, `DECISION`) in a review round: the assignee, the time, the round (V36), one per stage and round | SELECT, INSERT (claim by self, guarded), under row-level security; never UPDATE or DELETE |
| `review_step` | The reviewer's recommendation with its finding, the decision authority's return with its reason, in its round (V36) | SELECT (staff who see the case, never the applicant), INSERT (the person assigned); never UPDATE or DELETE |
| `payment_policy` | The payment gate and the only approved provider (one row, V18) | SELECT; changed through `payment_policy_apply()` |
| `fee_schedule` | DEMO fees per application type, versioned (V18) | SELECT, INSERT (a new version), UPDATE of `valid_to` (closing, once); never DELETE |
| `payment_request` | What an applicant owes for an application, its DEMO-PAY reference, status and expiry (V18). **Row-level security:** visible with its application | SELECT, INSERT (the applicant, guarded), UPDATE of `provider_charge_id` (once, while pending); the status only through the payment functions |
| `payment_record` | Every authenticated provider report with its outcome (V18) | none: written and read through the payment functions |
| `payment_exception_resolution` | The finance officer's resolution of an exception (V18) | none: written through `payment_exception_resolve()` |
| `issued_document` | The registry of documents issued by SNIGF, with their signed manifest and status (V20) | insert as the applicant (or a re-issue by `document.issued.manage`); update of the status columns only, by `document.issued.manage` |
| `issued_document_artifact` | The exact PDF of each issued document (V20) | insert only, matching the registered SHA-256 |
| `document_verification` | Every public verification and its outcome (V20) | insert only (in one's own name or anonymously); read by `document.incident.review` |
| `verification_incident` | Altered, fabricated and registry-integrity incidents (V20) | insert open; resolved once by `document.incident.review` |
| `register_party` | A holder, beneficiary, depositor or notary as the register knows them; `DEMO` in every name and identity number (V21) | function only; never changed |
| `land_title` | A title's identity, created by a registered CREATION: `SYNTHETIC_DEMO`, or `IMMATRICULATION` naming its approved case (V21, V34) | function only; never changed |
| `inscription` | One numbered entry and its status, chain hash and authority; a CREATION may name the case it was proposed from (V21, V34) | function only; frozen once final; the case never changed |
| `inscription_holder` | Holders and exact shares of an inscription (V21) | function only, with its proposal |
| `inscription_charge` | The charge or restriction of an inscription (V21) | function only, with its proposal |
| `inscription_signature` | One per signing act: canonical bytes, the officer's WebAuthn evidence with a copy of the public key, the `RECORD` seal (V21) | function only; never changed |
| `title_version` | The derived state after each registered inscription (V21) | written by the database only; never changed |
| `title_parcel` | The parcel version a title version rests on (V21) | written by the database only |
| `title_relation` | Parent and child titles; modelled, used from slice 4 (V21) | no writer yet |
| `pending_transaction` | A deposited transaction, at the counter or through a professional account with its account and capacity; one `HOLDING` per title (V21, V26) | function only; moves forward |
| `transaction_conflict` | A later deposit against the holding one; decided once (V21) | function only |
| `register_migration_batch` | Modelled for a future migration of real titles; only `SYNTHETIC_DEMO` is possible (V21) | no writer: the application has no grant |
| `deposit_document` | A file of a deposit, counter or professional: metadata, uploader, time, SHA-256; a replacement names its original, the request and its approver (V22, V26, V29); its retention class (V30) | function only; never changed or deleted |
| `deposit_document_replacement` | A request to replace a deposit's document: the new file, reason, requester and channel; pending, then approved by another conservator, rejected or withdrawn (V29); its retention class (V30) | function only; decided once; never deleted, its file kept |
| `completeness_replacement` | A document an information request names for replacement, with the reason (V29) | insert by the request's officer, in its transaction; never changed |
| `retention_class` | A kind of kept record, a description, and a schedule's reference and approval date, both empty while none is approved (V30) | none: read with `records.retention.read`; never changed |
| `legal_hold` | A hold on one document, every document of a deposit, every piece of evidence of a professional (V30), or a case's documents (every one, later ones included), one application document, counter file, stage file or objection file (V35) | function only; read with `records.retention.read`; never changed or deleted |
| `legal_hold_release` | A hold's release, asked by one and decided by another (V30) | function only; decided once; never deleted |
| `procedure_stage` | The stages procedures A and B may list: procedure, rank, the stage needed before, the recorder's permission, labels (V31) | SELECT; never changed |
| `procedure_stage_record` | One record of a stage of a case: outcome, finding, details, cited versions, the record it corrects and why, officer, time (V32) | function only; read by `procedure_readable`; never changed or deleted |
| `procedure_stage_file` | A file attached to a stage record (V32) | function only; never changed or deleted |
| `procedure_notice` | The notice a publication opened: number, parcel, locality, office, period, its end, the notice it replaces (V33) | function only; read by `procedure_readable`, the public through `procedure_public_notices()`; never changed |
| `procedure_objection` | An objection received at the counter: objector, interest, statement, late, recorder, retry key (V33) | function only; read by `procedure_readable` without the identity columns, which only `procedure_objector_identity()` returns, to objection officers, one objection at a time; never changed |
| `procedure_objection_decision` | The decision on an objection: outcome, grounds, stages to examine again, instructions to the applicant, decider (V33) | function only; once per objection; never changed |
| `procedure_objection_file` | A file received with an objection (V33) | function only; never changed or deleted |
| `case_person`, `case_role` | A person of a case by the applicant's reference, the applicant's account on theirs only, and their explicit roles (V35) | written at submission; read by `case_party_readable`; never changed |
| `case_person_identity` | Append-only versions of a person's identity: DECLARED, then RECORDED from a cited document, each correction naming the one it replaces with a reason; always `UNVERIFIED_DEMO`; the document's optional `valid_until` and whether it had expired when transcribed (V35) | function only; never changed |
| `case_ownership_statement`, `case_ownership_share` | Append-only versions of who owns what: owner, interest, exact share, a usufruct's term (`LIFE` or `UNTIL` a date), each RECORDED share citing its document (V35) | function only; never changed |
| `case_mandate`, `case_mandate_subject` | Append-only versions of a representative's mandate: whom, the scope, the mandate document (V35) | function only; never changed |
| `case_party_file` | A document presented at the counter for a person, scanned by the intake officer (V35) | function only; never changed or deleted |
| `case_party_check` | One check of one recorded version, by another officer: MATCHES says it corresponds to the document presented, never an authentication (V35) | function only; once per version; never changed |
| `case_party_exception` | A supervisor's documented exception for an identity document expired when transcribed, under the DEMO policy, with a reason, never by the recorder (V35) | function only; once per version; never changed |
| `case_reconsideration` | The reconsideration of an approved case (V36): the round it opens, the decision it reconsiders, its grounds (the objections upheld after that decision), the stages reopened and those added, the justification, who opened it and when | function only (`procedure_reconsider`); one per decision; read under `procedure_readable`; never changed |
| `document_category_retention` | The retention class of each application document category (V35) | reference; read by the trigger that sets `document_version.retention_class` |
| `professional_profile` | A notary's or sworn surveyor's profession, credential and status (V23) | read by its owner; written by the lifecycle functions from step 2; never deleted |
| `professional_verification` | How a professional's credential and identity were checked, by whom, when (V24) | function only; read by verifiers and approvers; never changed |
| `professional_verification_document` | Files supporting a verification (V24) | function only, by the verifier; read by verifiers and approvers; never changed |
| `professional_request` | A change a second administrator decides: activation, reinstatement, revocation, office change (V24) | function only; decided or expired once |
| `professional_office` | The offices a professional serves (V24) | added and removed only by an approved request |
| `professional_history` | Every step of a professional account (V24) | function only; never changed |
| `decision` | The simulated outcome with its grounds, the cited document versions, the recommendation followed, the author; one per review round (V36), the latest round's being the one that counts, earlier ones kept unchanged | SELECT (staff who see the case, the applicant), INSERT (the decision authority assigned, guarded); never UPDATE or DELETE |
| `mfa_reset_request` | Supervised second-factor resets: person, reason, requester, status, confirmer, how the identity was checked (V10) | SELECT, INSERT, UPDATE of decision columns |
| `role_assignment_request` | Four-eyes requests to assign a role at an office: requester, reason, decision. Approval creates the `role_assignment` with the same id (V8) | SELECT, INSERT, UPDATE of decision columns |
| `role_change_request` | Four-eyes requests to create, change or retire a custom role: proposal (JSON), reason, requester, decision | SELECT, INSERT, UPDATE of decision columns |
| `permission_grant` | Special grants: user, permission, optional office, reason, `valid_until`, `max_uses`, `uses`, status, requester, approver, revocation | SELECT, INSERT, UPDATE of decision, `uses` and revocation columns |
| `spring_session_attributes` | Session values: only `snigf.auth.user`, `snigf.auth.level`, `snigf.auth.at` (plain values, see chapter 3) | SELECT, INSERT, UPDATE, DELETE |

The geometry error codes returned by `normalize_parcel_geometry()` are listed in the
Slice 1 design ("Error format").

## The audit chain

For every inserted event, the trigger `audit_event_chain()`:

1. takes the advisory lock `hashtextextended('snigf.audit_event.chain', 0)`;
2. reads the last row;
3. sets `chain_pos = last + 1`, `occurred_at = clock_timestamp()` and
   `prev_hash = last.hash` (32 zero bytes for the first event);
4. sets `hash = sha256(prev_hash || audit_canonical(row))`.

The client's values for these four columns are ignored.

The canonical encoding (`snigf-audit-v1`) and the checkpoint payload
(`snigf-audit-checkpoint-v1`) are specified in [`docs/audit.md`](../audit.md). The Java
implementation is `ChainedEvent` and `AuditEncoding`; `CanonicalHashParityIT` proves both
sides produce identical bytes.

### Columns of `audit_event`

| Column | Source |
| --- | --- |
| `chain_pos`, `occurred_at`, `prev_hash`, `hash` | database trigger |
| `id` | application, UUIDv7 |
| `actor_type`, `actor_id`, `actor_label`, `actor_roles` | security context or `SystemActor`; constraint `ck_actor` keeps them coherent |
| `action` | `AuditAction` (closed list) |
| `entity_type`, `entity_id`, `entity_ref` | the service |
| `outcome` | `SUCCESS`, `DENIED` or `FAILED` |
| `reason` | the actor's justification (at most 1000 characters) |
| `correlation_id` | server-generated per request (`CorrelationIdFilter`) or per scheduled task |
| `source_ip` | browser address from the proxy, believed only from the admitted proxy |
| `details` | JSON object of plain values, at most `SNIGF_AUDIT_MAX_DETAILS_BYTES` |

### Audit actions

| Action | Emitted when | Module |
| --- | --- | --- |
| `USER_REGISTERED` | an applicant account is created | identity |
| `LOGIN_SUCCEEDED` | a login completes | identity |
| `LOGIN_FAILED` | a login attempt fails | identity |
| `ACCOUNT_LOCKED` | an account is locked after failures | identity |
| `MFA_ENROLLED` | a second factor is registered | identity |
| `MFA_VERIFIED` | a second factor is verified | identity |
| `MFA_RECOVERY_CODE_USED` | a recovery code is consumed | identity |
| `MFA_RESET_REQUESTED` | an administrator requests the reset of a person's second factor; `DENIED` for oneself | identity |
| `MFA_RESET` | the person's supervisor confirms the reset (actor), which the database performs; details: requester, identity check, keys removed, sessions ended; `DENIED` when four-eyes refused it | identity |
| `MFA_RESET_REJECTED` | the supervisor rejects the reset | identity |
| `MFA_KEY_REMOVED` | a staff member removes one of their own security keys (label, keys remaining) | identity |
| `LOGOUT` | a session ends on request | identity |
| `ROLE_ASSIGNMENT_REQUESTED` | an administrator requests a role for a staff member; `DENIED` for a self-assignment | identity |
| `ROLE_ASSIGNMENT_REJECTED` | a second administrator rejects the request | identity |
| `ROLE_GRANTED` | a second administrator approves a role request (the assignment exists from then); `DENIED` when four-eyes refused the approval | identity |
| `ROLE_REVOKED` | a role is revoked | identity |
| `ROLE_DEFINITION_REQUESTED` | an administrator requests to create, change or retire a custom role | identity |
| `ROLE_DEFINITION_APPROVED` | a second administrator approves it (applied); `DENIED` when four-eyes or self-benefit refused it | identity |
| `ROLE_DEFINITION_REJECTED` | a second administrator rejects it | identity |
| `PERMISSION_GRANT_REQUESTED` | an administrator requests a special grant for a staff member | identity |
| `PERMISSION_GRANT_APPROVED` | a second administrator approves it; `DENIED` when four-eyes refused it | identity |
| `PERMISSION_GRANT_REJECTED` | a second administrator rejects it | identity |
| `PERMISSION_GRANT_REVOKED` | a special grant is revoked before its end | identity |
| `PERMISSION_GRANT_USED` | an action relied on a special grant: `SUCCESS` (use counted) or `FAILED` (use given back) | identity |
| `PARCEL_CREATED` | a parcel and its first version are created | parcel |
| `PARCEL_CREATE_REJECTED` | a parcel fails validation | parcel |
| `PARCEL_CORRECTED` | a correction adds a new version, with its reason | parcel |
| `PARCEL_CORRECT_REJECTED` | a correction fails validation (recorded even though nothing is saved) | parcel |
| `CONFLICT_ALERT_RAISED` | a parcel version raised an overlap or duplicate alert (type, other parcel and version, intersection and shares or reference; same correlation as the write) | conflict |
| `CONFLICT_ALERT_SUPERSEDED` | a correction closed an open alert of its parcel | conflict |
| `CONFLICT_POLICY_CHANGED` | the detection thresholds changed at startup (new and previous values) | conflict |
| `CONFLICT_ALERT_RESOLVED` | an alert was resolved (outcome, both parcels and versions; the note as reason) | conflict |
| `APPLICATION_TYPE_CHANGED` | a type of the catalogue got a new version at startup (code, version, available, previous version) | application |
| `APPLICATION_DRAFT_CREATED` | an applicant started a draft (type and version) | application |
| `APPLICATION_DRAFT_UPDATED` | a draft was saved (fields present, whether a parcel is named; never the values) | application |
| `APPLICATION_DRAFT_DELETED` | a draft was deleted by its owner | application |
| `APPLICATION_SUBMITTED` | an application was submitted (reference, type version, office, parcel) | application |
| `APPLICATION_SUBMIT_REJECTED` | a submission was refused: every missing item (recorded even though nothing changed) | application |
| `DOCUMENT_UPLOADED` | a file was kept as a new version (category, version, type, size, SHA-256) | document |
| `DOCUMENT_REJECTED` | an upload was refused (code, size, what the bytes were); nothing kept | document |
| `DOCUMENT_DOWNLOADED` | a stored version was downloaded | document |
| `DOCUMENT_INTEGRITY_FAILED` | stored bytes no longer matched their hash; not served | document |
| `DOCUMENT_ORPHANS_REMOVED` | the cleanup removed files nobody references (counts) | document |
| `COMPLETENESS_ACCEPTED` | an intake officer accepted a complete case (office) | application |
| `COMPLETENESS_INFO_REQUESTED` | an intake officer requested information (office, categories) | application |
| `COMPLETENESS_RESPONSE_SENT` | the applicant responded (with or without a message; what is still missing) | application |
| `COMPLETENESS_REJECTED` | an acceptance or request was refused (`ITEMS_MISSING`, `PAYMENT_REQUIRED`, `INVALID_TRANSITION`, `APPLICANT_CANNOT_REVIEW` ...) | application |
| `CASE_CLAIMED` | a reviewer or decision authority claimed a case (stage, office) | review |
| `REVIEW_RECOMMENDED` | the reviewer recorded a recommendation (the recommendation; never the finding's text) | review |
| `DECISION_RETURNED` | the decision authority returned the case to review | review |
| `DECISION_RECORDED` | the simulated decision was recorded (outcome, versions cited, `simulated`) | review |
| `REVIEW_REJECTED` | a claim, recommendation, return or decision was refused (`ALREADY_ASSIGNED`, `RECOMMENDER_CANNOT_DECIDE`, `OPEN_ALERT`, `STALE_VERSION` ...) | review |
| `PAYMENT_FEE_CHANGED` | a DEMO fee version was opened or closed at start-up (type, amount, previous amount) | payment |
| `PAYMENT_POLICY_CHANGED` | the payment gate setting changed at start-up | payment |
| `PAYMENT_REQUESTED` | an applicant opened a payment (reference, application, amount, scenario, provider, expiry, `demo`) | payment |
| `PAYMENT_REFUSED` | a payment or resolution was refused (`ALREADY_PAID`, `PAYMENT_PENDING`, `IDEMPOTENCY_KEY_REQUIRED`, `APPLICATION_NOT_FOUND`, `ALREADY_RESOLVED` ...) | payment |
| `PAYMENT_PROVIDER_UNAVAILABLE` | the provider could not take a charge; the request stays pending without one | payment |
| `PAYMENT_CALLBACK_ACCEPTED` | an authenticated callback was decided (outcome, transaction, reference, amounts, key version) | payment |
| `PAYMENT_CALLBACK_REJECTED` | a callback was not authentic or not readable (`SIGNATURE_MISSING`, `SIGNATURE_INVALID`, `TIMESTAMP_OUT_OF_WINDOW`, `PROVIDER_NOT_RECOGNISED`, `CALLBACK_MALFORMED` ...); nothing of it is stored | payment |
| `PAYMENT_CALLBACK_DUPLICATE` | a callback for a transaction already recorded; nothing changed | payment |
| `PAYMENT_EXCEPTION_RAISED` | a report became an exception (`AMOUNT_MISMATCH`, `UNMATCHED_REFERENCE`, `AFTER_EXPIRY`, `ALREADY_SETTLED`) | payment |
| `PAYMENT_EXPIRED` | a pending payment expired (`PENDING_TTL_ELAPSED` by the sweep, `CALLBACK_AFTER_EXPIRY` by a late callback) | payment |
| `PAYMENT_EXCEPTION_RESOLVED` | the finance officer resolved an exception (resolution, note length) | payment |
| `DOCUMENT_ISSUED` | a document was issued (number, type, template, key version, `demo`), or could not be (`FAILED`: key custody unavailable) | issuance |
| `DOCUMENT_VERIFIED` | a public verification ran (channel, outcome, reason, number when known); never the presented file | issuance |
| `DOCUMENT_REVOKED` | the document officer revoked a document (number, reason length) | issuance |
| `DOCUMENT_CANCELLED` | the document officer cancelled a document (number, reason length) | issuance |
| `DOCUMENT_SUPERSEDED` | a re-issue replaced a document (old and new numbers, reason length) | issuance |
| `DOCUMENT_STATUS_REFUSED` | a status change, re-issue or resolution was refused (`NOT_VALID`, `OWN_DOCUMENT`, `REASON_REQUIRED`, `INCIDENT_RESOLVED` ...) | issuance |
| `VERIFICATION_INCIDENT_OPENED` | a verification opened an incident (`ALTERED`, `FABRICATED`, `REGISTRY_INTEGRITY`) | issuance |
| `VERIFICATION_INCIDENT_RESOLVED` | the document officer resolved an incident (resolution, note length) | issuance |
| `REGISTER_PARTY_RECORDED` | a party was added to the register (office, kind) | register |
| `REGISTER_INSCRIPTION_PROPOSED` | an inscription was proposed (kind, office) | register |
| `REGISTER_INSCRIPTION_CONFIRMATION_REQUESTED` | the proposer of a dual-control inscription signed it | register |
| `REGISTER_INSCRIPTION_CONFIRMED` | a second conservator confirmed it, which also registers it | register |
| `REGISTER_INSCRIPTION_REGISTERED` | an inscription was registered, signed (kind, number, credential) | register |
| `REGISTER_INSCRIPTION_REJECTED` | a conservator rejected a proposal (reason) | register |
| `REGISTER_INSCRIPTION_WITHDRAWN` | its proposer withdrew a proposal (reason) | register |
| `REGISTER_TRANSACTION_DEPOSITED` | a deposit was recorded (kind, `channel`, status, review date; through a professional account, the account and capacity) | register |
| `REGISTER_TRANSACTION_WITHDRAWN` | a deposit's withdrawal was recorded (reason) | register |
| `REGISTER_TRANSACTION_REFUSED` | a conservator refused a deposit (reason) | register |
| `REGISTER_CONFLICT_OPENED` | a second deposit opened a conflict | register |
| `REGISTER_CONFLICT_RESOLVED` | a conservator decided a conflict (outcome, reason) | register |
| `REGISTER_LOCK_OVERDUE` | a holding lock passed its review date, recorded once; nothing is released | register |
| `REGISTER_REFUSED` | a register operation was refused (`code`, `operation`), on its own transaction | register |
| `REGISTER_DEPOSIT_DOCUMENT_ADDED` | a file was kept with a deposit (category, type, size, SHA-256) | register |
| `REGISTER_DEPOSIT_DOCUMENT_REPLACED` | a second conservator approved a replacement: the new file added, the original kept (`replacement`, `document`); before V29, a correction by one conservator (reason, `replaces`) | register |
| `REGISTER_DEPOSIT_DOCUMENT_REPLACEMENT_REQUESTED` | a replacement of a deposit's document was asked for, with its reason and the new file's type, size and SHA-256; the original is the entity | register |
| `REGISTER_DEPOSIT_DOCUMENT_REPLACEMENT_REJECTED` | a second conservator rejected a replacement (reason); the file kept | register |
| `REGISTER_DEPOSIT_DOCUMENT_REPLACEMENT_WITHDRAWN` | the requester withdrew their replacement request; the file kept | register |
| `REGISTER_DEPOSIT_DOCUMENT_REPLACEMENT_DOWNLOADED` | a replacement request's file was downloaded | register |
| `REGISTER_DEPOSIT_DOCUMENT_REJECTED` | a file was refused by the checks of ADR-033 (`code`); nothing kept | register |
| `REGISTER_DEPOSIT_DOCUMENT_DOWNLOADED` | a deposit's file was downloaded | register |
| `REGISTER_DEPOSIT_DOCUMENT_INTEGRITY_FAILED` | a deposit's file no longer matches its hash, and was not served | register |
| `REGISTER_TITLE_LOOKED_UP` | a professional looked up a title number (found or not), with their capacity; throttled per account | register |
| `PROFESSIONAL_REQUESTED` | a notary or sworn surveyor requested an account (capacity) | professional |
| `PROFESSIONAL_VERIFIED` | an administrator verified the credential and proposed offices | professional |
| `PROFESSIONAL_EVIDENCE_ADDED` | the verifier added a supporting file (type, size, SHA-256) | professional |
| `PROFESSIONAL_EVIDENCE_READ` | verification evidence was read or downloaded | professional |
| `PROFESSIONAL_APPROVED` | a second administrator approved the account | professional |
| `PROFESSIONAL_REJECTED` | a second administrator rejected the account (reason) | professional |
| `PROFESSIONAL_SUSPENDED` | one administrator suspended the account (reason) | professional |
| `PROFESSIONAL_REINSTATEMENT_REQUESTED` | a reinstatement was requested (reason) | professional |
| `PROFESSIONAL_REINSTATED` | a second administrator reinstated the account | professional |
| `PROFESSIONAL_REVOCATION_REQUESTED` | a revocation was requested (reason) | professional |
| `PROFESSIONAL_REVOKED` | a second administrator revoked the account | professional |
| `PROFESSIONAL_OFFICE_CHANGE_REQUESTED` | an office change was requested (offices added and removed) | professional |
| `PROFESSIONAL_OFFICES_CHANGED` | a second administrator changed the offices | professional |
| `PROFESSIONAL_CHANGE_REJECTED` | a second administrator rejected a requested change (reason) | professional |
| `PROFESSIONAL_REQUEST_EXPIRED` | a request passed its time to live undecided | professional |
| `PROFESSIONAL_REFUSED` | a professional-account operation was refused (`code`, `operation`) | professional |
| `RECORD_HOLD_PLACED` | a system administrator placed a legal hold (subject, reason) | retention |
| `RECORD_HOLD_RELEASE_REQUESTED` | the release of a hold was asked for (reason) | retention |
| `RECORD_HOLD_RELEASED` | a second system administrator approved the release; the hold is kept, released | retention |
| `RECORD_HOLD_RELEASE_REJECTED` | a second system administrator rejected the release (reason); the hold stays in force | retention |
| `RECORD_RETENTION_READ` | retention classes, holds or one record's retention were read (what, and the subject) | retention |
| `RECORD_REFUSED` | a retention or hold operation was refused (`code`, `operation`), on its own transaction | retention |
| `PROCEDURE_STAGE_RECORDED` | an officer recorded a stage of a case's procedure (stage, outcome, files, cited versions); subject: the application | procedure |
| `PROCEDURE_STAGE_CORRECTED` | a new record of a stage replaced the latest one (stage, the record replaced, reason); both are kept | procedure |
| `PROCEDURE_STAGE_FILE_DOWNLOADED` | a file attached to a stage record was read (record, file) | procedure |
| `PROCEDURE_NOTICE_PUBLISHED` | a publication opened a notice (number, record, period, end, the notice replaced) | procedure |
| `PROCEDURE_OBJECTION_RECORDED` | an objection was recorded at the counter (objection, number, interest, late, files); never the objector's identity; a retry is not recorded again | procedure |
| `PROCEDURE_OBJECTION_DECIDED` | an objection was decided (objection, number, outcome, stages to examine again); the grounds as the reason | procedure |
| `PROCEDURE_OBJECTION_FILE_DOWNLOADED` | a file received with an objection was read (objection, file) | procedure |
| `PROCEDURE_OBJECTOR_IDENTITY_READ` | an objector's identity document was read, one objection at a time (objection, number); never the identity itself (D30) | procedure |
| `PROCEDURE_REGISTRATION_PROPOSED` | a CREATION was proposed from an approved case (inscription, the case's reference, office); the case is a subject too | register |
| `PROCEDURE_NOTICE_ISSUED` | the DEMO notice of registration issued (its number, the inscription, the kind, the title, `REGISTRATION` or `RETRY`), or not issued for now (`FAILED`, `KEY_CUSTODY_UNAVAILABLE`); on the case | issuance |
| `PROCEDURE_DELIVERY_RECORDED` | the collection of the notice recorded, awaiting a second officer (the kind of recipient, the date, the notice, the title; never the identity number presented); its subjects are the case and the title | procedure |
| `PROCEDURE_DELIVERY_CONFIRMED` | a second counter officer confirmed the recorded collection, having typed the identity presented (never the number); the case is collected; subjects the case and the title | procedure |
| `PROCEDURE_DELIVERY_REJECTED` | a counter officer rejected a wrong collection record, the reason as its reason; it is recorded again | procedure |
| `CASE_PARTY_FILE_ADDED` | a document presented at the counter was kept for a person of a case (file, purpose, SHA-256) | procedure |
| `CASE_PARTY_FILE_DOWNLOADED` | such a document was read (file, purpose) | procedure |
| `CASE_PARTY_IDENTITY_RECORDED` | an identity was transcribed from a cited document (person, version, `UNVERIFIED_DEMO`); never the number itself | procedure |
| `CASE_PARTY_IDENTITY_CORRECTED` | a transcription was corrected by a new version (person, version, the reason) | procedure |
| `CASE_OWNERSHIP_RECORDED` | the ownership statement was recorded from the documents (statement, number of shares) | procedure |
| `CASE_MANDATE_RECORDED` | a representative's mandate was recorded from its document (mandate, representative, scope) | procedure |
| `CASE_PARTY_CHECKED` | a second officer checked a recorded version (target, outcome); the meaning recorded: corresponds to the document presented, not authenticated | procedure |
| `CASE_PARTY_EXCEPTION_AUTHORISED` | a supervisor authorised an exception for an expired identity document (identity version, policy, reason) | procedure |
| `CASE_PARTIES_READ_FOR_REGISTRATION` | a conservator read a case's approved owners and their evidence for its registration (the case, purpose `REGISTRATION`); never an identity number | register |
| `CASE_RECONSIDERATION_OPENED` | a supervisor reopened an approved case in a new round (the justification as reason; round, decision reconsidered, stages reopened and added, objection numbers) | procedure |
| `PROCEDURE_REFUSED` | a procedure operation was refused (`code`, `operation`, stage), on its own transaction | procedure |
| `CONFLICT_ALERT_RESOLVE_REJECTED` | a resolution was refused (`RESOLVER_IS_AUTHOR`, `STALE_VERSION`, `ALERT_NOT_OPEN`, note or outcome missing; recorded even though nothing changed) | conflict |
| `ACCESS_DENIED` | an authenticated call is refused by an access rule | shared security |
| `AUDIT_EVENTS_READ` | someone reads audit events | audit |
| `AUDIT_TIMELINE_READ` | someone reads a case's or a parcel's timeline (type, reference, events returned) | audit |
| `AUDIT_VERIFIED` | a chain verification ran (details hold the result) | audit |
| `AUDIT_CHECKPOINT_CREATED` | a checkpoint was signed, or refused (`FAILED`) | audit |

### Verification findings

| Kind | Meaning |
| --- | --- |
| `GAP` | a position is missing: an event was deleted |
| `PREV_HASH` | an event does not link to the previous hash |
| `CONTENT_HASH` | an event's content no longer matches its hash |
| `CHECKPOINT_SIGNATURE` | a checkpoint's signature does not verify, or its copies disagree |
| `CHECKPOINT_MISMATCH` | the chain's hash at a checkpoint differs from the signed head |
| `TRUNCATED` | a checkpoint signs a position the chain no longer reaches |
| `CHECKPOINT_UNREADABLE` | a checkpoint file cannot be parsed |
