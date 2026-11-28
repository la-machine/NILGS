-- SNIGF/NILGS - Copyright (c) 2026 FLYT.
-- Author: Pythagore.
--
-- V38: the DEMO notice of registration and the collection (Slice 4, ADR-042 step 7, §6, D25, D27, D29). DEMO only: the
-- notice is not a land title, not a certificate of ownership and has no legal effect; the collection is a record of a
-- handover at the counter, nothing more.
--
--   DEMO_REGISTRATION_NOTICE   a second type in ADR-039's registry. Issued after a case's CREATION or TRANSFER is
--                              registered, in its own transaction, for the case's applicant, once per inscription
--                              (operation key REGISTRATION_NOTICE:<inscription>). Issued by whoever may issue it at the
--                              case's office: the conservators (who registered it) and the counter officers who hand it
--                              over (procedure.delivery.record), who also ask for it again after a failure. A case has
--                              one valid notice at most; once the document officer revokes or cancels it, a new one may be
--                              issued, naming the one it follows (REGISTRATION_NOTICE:<inscription>:AFTER:<notice>).
--                              The applicant's own issuance path stays the acknowledgment's only.
--   the notice's guard         an ordinary trigger, under row-level security like its caller: its only read beyond it is
--                              registration_notice_expected(), the six facts a notice must print, for the case's issuers
--                              and the document officers who re-issue it; nobody else learns whether a case exists or
--                              is registered from a refusal.
--   registration_notice_facts  what the notice prints, read by its issuers only: the case, the title, the inscription,
--                              its time and its holders with their interest and share. Never an identity number.
--   the holders, corrected     a holder's identity is corrected in the register by a CORRECTION of the case's inscription
--                              (ADR-040, two conservators); the notice and the collection read the latest one.
--   procedure_delivery         the physical handover, recorded by a counter officer, append-only: the date, the
--                              recipient (a holder of the registered inscription, or a representative of one with their
--                              authority document's reference), the identity presented, the officer. Only once the notice
--                              is valid; never by the applicant, a person of the case, or anyone without
--                              procedure.delivery.record at the case's office. A holder's presented identity must be the
--                              one registered.
--   procedure_delivery_review  a second counter officer, never the recorder, confirms the handover by typing the number
--                              of the identity they see presented, without being shown the first; only then is the case
--                              collected. Or either officer rejects a wrong record, with a reason, and it is recorded
--                              again. Once confirmed, the collection is final.
--   procedure_case_collection  the registration, the notice and the collection of a case for its readers (V32), with
--                              whether the reader may ask for a notice, record, confirm or reject, and why not.
--   application_registration   the applicant's statuses after the decision, read from the records (§6): registered,
--                              notice issued (its number), collected (the date, once confirmed). Never the recipient or
--                              the officers.
--
-- Refusals raise PC001 with a reason code (procedure_refuse, V32).

SET search_path = snigf, public;

-- --- The notice as a document type ----------------------------------------------------------------------------------

ALTER TABLE issued_document DROP CONSTRAINT issued_document_doc_type_check;
ALTER TABLE issued_document ADD CONSTRAINT issued_document_doc_type_check
    CHECK (doc_type IN ('DEMO_SUBMISSION_ACKNOWLEDGMENT', 'DEMO_REGISTRATION_NOTICE'));

-- The registered CREATION or TRANSFER of a case, if any (one at most: V34, V37).
CREATE FUNCTION case_registered_inscription(p_application uuid) RETURNS inscription
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT i.* FROM inscription i
     WHERE i.application_id = p_application AND i.status = 'REGISTERED' AND i.kind IN ('CREATION', 'TRANSFER')
     ORDER BY i.registered_at DESC LIMIT 1
$$;

-- The holders an inscription names now: those of the latest registered CORRECTION of it (ADR-040, two conservators),
-- else its own. This is how an outdated identity is corrected before a collection.
CREATE FUNCTION inscription_current_holders(p_inscription uuid) RETURNS SETOF inscription_holder
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT h.* FROM inscription_holder h
     WHERE h.inscription_id = coalesce((SELECT c.id FROM inscription c
                                         WHERE c.kind = 'CORRECTION' AND c.status = 'REGISTERED' AND c.target_inscription_id = p_inscription
                                         ORDER BY c.number DESC LIMIT 1), p_inscription)
$$;

-- Who may issue a case's notice of registration: staff at the case's office who register (the conservators) or who hand
-- it over (procedure.delivery.record); never its applicant.
CREATE FUNCTION registration_notice_issuer(p_application uuid, p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT p_actor IS NOT NULL AND EXISTS (
        SELECT 1 FROM application a
         WHERE a.id = p_application AND a.office_id IS NOT NULL AND a.applicant_id <> p_actor
           AND (holds_at(p_actor, 'register.inscribe', a.office_id) OR holds_at(p_actor, 'register.confirm', a.office_id)
                OR holds_at(p_actor, 'procedure.delivery.record', a.office_id)))
$$;

-- What the notice prints, for its issuers: one row once the case is registered, none before.
CREATE FUNCTION registration_notice_facts(p_application uuid)
RETURNS TABLE (inscription_id uuid, inscription_number int, kind text, title_number text, registered_at timestamptz,
               reference text, office_code text, parcel_reference text, applicant_id uuid, holders jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT i.id, i.number, i.kind, t.number, i.registered_at, a.reference::text, o.code, a.parcel_reference::text, a.applicant_id,
           coalesce((SELECT jsonb_agg(jsonb_build_object('name', p.full_name, 'interest', h.interest, 'shareNum', h.share_num,
                                                         'shareDen', h.share_den) ORDER BY p.full_name, h.interest)
                       FROM inscription_current_holders(i.id) h JOIN register_party p ON p.id = h.party_id), '[]'::jsonb)
      FROM application a
      JOIN office o ON o.id = a.office_id
      JOIN LATERAL case_registered_inscription(a.id) i ON i.id IS NOT NULL
      JOIN land_title t ON t.id = coalesce(i.title_id, i.new_title_id)
     WHERE a.id = p_application AND registration_notice_issuer(a.id, current_actor())
$$;

-- The facts a notice of the case must print, as the register holds them: the guard's only read beyond row-level
-- security. One row for the case's issuers, and for a document officer re-issuing one of its notices (ADR-039); none
-- for anyone else, nor before the registration.
CREATE FUNCTION registration_notice_expected(p_application uuid)
RETURNS TABLE (inscription_id uuid, applicant_id uuid, office_id uuid, reference text, title_number text,
               inscription_number int, kind text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT i.id, a.applicant_id, a.office_id, a.reference::text, t.number, i.number, i.kind
      FROM application a
      JOIN LATERAL case_registered_inscription(a.id) i ON i.id IS NOT NULL
      JOIN land_title t ON t.id = coalesce(i.title_id, i.new_title_id)
     WHERE a.id = p_application
       AND (registration_notice_issuer(a.id, current_actor())
            OR (holds_everywhere(current_actor(), 'document.issued.manage')
                AND EXISTS (SELECT 1 FROM issued_document d WHERE d.subject_id = a.id AND d.doc_type = 'DEMO_REGISTRATION_NOTICE')))
$$;

-- A notice prints what the register says, for the case's applicant, at the case's office. Its first issuance names its
-- registered inscription in its operation key; a case has one valid notice at most; after a revocation or a
-- cancellation, a new one names the notice it follows; a re-issue (ADR-039) keeps what the replaced one printed. Not
-- SECURITY DEFINER: it reads the register through registration_notice_expected() only, and the notices as its caller.
CREATE FUNCTION issued_document_notice_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    e        record;
    previous issued_document;
    latest   issued_document;
BEGIN
    IF NEW.doc_type <> 'DEMO_REGISTRATION_NOTICE' THEN
        RETURN NEW;
    END IF;
    -- One issuance at a time per case: "no valid notice yet" is checked under this lock.
    PERFORM pg_advisory_xact_lock(hashtextextended('snigf.registration_notice:' || NEW.subject_id::text, 0));
    SELECT * INTO e FROM registration_notice_expected(NEW.subject_id);
    IF e.inscription_id IS NULL THEN
        -- The same answer whether the case is unknown, unregistered or someone else's to issue.
        RAISE EXCEPTION 'no notice of registration to issue' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.subject_type <> 'APPLICATION' OR NEW.issued_to <> e.applicant_id OR NEW.office_id IS DISTINCT FROM e.office_id
       OR NEW.subject_ref <> e.reference OR NEW.printed ->> 'reference' IS DISTINCT FROM e.reference
       OR NEW.printed ->> 'titleNumber' IS DISTINCT FROM e.title_number
       OR NEW.printed ->> 'inscriptionNumber' IS DISTINCT FROM e.inscription_number::text
       OR NEW.printed ->> 'kind' IS DISTINCT FROM e.kind THEN
        RAISE EXCEPTION 'a notice of registration prints what the register says' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.supersedes IS NOT NULL THEN
        SELECT * INTO previous FROM issued_document WHERE id = NEW.supersedes;
        IF previous.id IS NULL OR previous.subject_id <> NEW.subject_id OR previous.doc_type <> NEW.doc_type
           OR previous.printed IS DISTINCT FROM NEW.printed THEN
            RAISE EXCEPTION 'a re-issued notice prints the same facts' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF EXISTS (SELECT 1 FROM issued_document d
                WHERE d.subject_id = NEW.subject_id AND d.doc_type = 'DEMO_REGISTRATION_NOTICE' AND d.status = 'VALID') THEN
        RAISE EXCEPTION 'a case has one valid notice of registration' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.operation_key = 'REGISTRATION_NOTICE:' || e.inscription_id::text THEN
        RETURN NEW;
    END IF;
    SELECT d.* INTO latest FROM issued_document d
     WHERE d.subject_id = NEW.subject_id AND d.doc_type = 'DEMO_REGISTRATION_NOTICE'
     ORDER BY d.issued_at DESC, d.id DESC LIMIT 1;
    IF latest.id IS NULL OR latest.status NOT IN ('REVOKED', 'CANCELLED')
       OR NEW.operation_key <> 'REGISTRATION_NOTICE:' || e.inscription_id::text || ':AFTER:' || latest.id::text THEN
        RAISE EXCEPTION 'a notice of registration is issued once per inscription, and again only after a revocation'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER issued_document_notice_guard BEFORE INSERT ON issued_document
    FOR EACH ROW EXECUTE FUNCTION issued_document_notice_guard();

-- The applicant's own issuance path is the acknowledgment's only; the notice is issued by its issuers, for the applicant.
ALTER POLICY issued_document_issue ON issued_document
    WITH CHECK ((doc_type = 'DEMO_SUBMISSION_ACKNOWLEDGMENT' AND issued_to = current_actor()
                 AND EXISTS (SELECT 1 FROM application a WHERE a.id = subject_id AND a.applicant_id = issued_to))
                OR (supersedes IS NOT NULL AND holds_everywhere(current_actor(), 'document.issued.manage')));
CREATE POLICY issued_document_notice_issue ON issued_document FOR INSERT TO snigf_app
    WITH CHECK (doc_type = 'DEMO_REGISTRATION_NOTICE' AND supersedes IS NULL AND registration_notice_issuer(subject_id, current_actor()));
-- Its issuers read it (a conservator does not read the office's applications), so that a retry finds it.
CREATE POLICY issued_document_notice_read ON issued_document FOR SELECT TO snigf_app
    USING (doc_type = 'DEMO_REGISTRATION_NOTICE' AND registration_notice_issuer(subject_id, current_actor()));

-- --- The collection -------------------------------------------------------------------------------------------------

CREATE TABLE procedure_delivery (
    id                  uuid PRIMARY KEY DEFAULT uuidv7(),
    application_id      uuid NOT NULL REFERENCES application (id),
    office_id           uuid NOT NULL REFERENCES office (id),
    inscription_id      uuid NOT NULL REFERENCES inscription (id),
    notice_id           uuid NOT NULL REFERENCES issued_document (id),
    delivered_on        date NOT NULL,
    recipient_kind      text NOT NULL CHECK (recipient_kind IN ('HOLDER', 'REPRESENTATIVE')),
    -- The holder collected for, or represented: a holder the registered inscription names now.
    holder_party_id     uuid NOT NULL REFERENCES register_party (id),
    recipient_name      text NOT NULL CHECK (length(btrim(recipient_name)) BETWEEN 2 AND 200),
    identity_kind       text NOT NULL CHECK (identity_kind ~ '^[A-Z_]{2,40}$'),
    identity_number     text NOT NULL CHECK (length(btrim(identity_number)) BETWEEN 2 AND 64),
    authority_reference text CHECK (authority_reference IS NULL OR length(btrim(authority_reference)) BETWEEN 3 AND 200),
    recorded_by         uuid NOT NULL REFERENCES app_user (id),
    recorded_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_delivery_authority CHECK ((recipient_kind = 'REPRESENTATIVE') = (authority_reference IS NOT NULL))
);
CREATE INDEX ix_procedure_delivery_case ON procedure_delivery (application_id, recorded_at DESC);
CREATE TRIGGER procedure_delivery_append_only BEFORE UPDATE OR DELETE ON procedure_delivery
    FOR EACH ROW EXECUTE FUNCTION reject_modification();
CREATE TRIGGER procedure_delivery_no_truncate BEFORE TRUNCATE ON procedure_delivery
    FOR EACH STATEMENT EXECUTE FUNCTION reject_modification();

-- A second officer's word on a recorded handover: confirmed (the case is collected, once) or rejected (with a reason,
-- and it may be recorded again). One review per record, never changed.
CREATE TABLE procedure_delivery_review (
    delivery_id     uuid PRIMARY KEY REFERENCES procedure_delivery (id),
    application_id  uuid NOT NULL REFERENCES application (id),
    decision        text NOT NULL CHECK (decision IN ('CONFIRMED', 'REJECTED')),
    reason          text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 10 AND 500),
    reviewed_by     uuid NOT NULL REFERENCES app_user (id),
    reviewed_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_review_reason CHECK ((decision = 'REJECTED') = (reason IS NOT NULL))
);
CREATE UNIQUE INDEX ux_procedure_delivery_confirmed ON procedure_delivery_review (application_id) WHERE decision = 'CONFIRMED';
CREATE TRIGGER procedure_delivery_review_append_only BEFORE UPDATE OR DELETE ON procedure_delivery_review
    FOR EACH ROW EXECUTE FUNCTION reject_modification();
CREATE TRIGGER procedure_delivery_review_no_truncate BEFORE TRUNCATE ON procedure_delivery_review
    FOR EACH STATEMENT EXECUTE FUNCTION reject_modification();

-- The valid notice of a case (a re-issued or a new one replaces the first), else the latest, if any.
CREATE FUNCTION case_registration_notice(p_application uuid) RETURNS issued_document
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT d.* FROM issued_document d
     WHERE d.subject_id = p_application AND d.doc_type = 'DEMO_REGISTRATION_NOTICE'
     ORDER BY (d.status = 'VALID') DESC, d.issued_at DESC, d.id DESC LIMIT 1
$$;

-- The case's handover record that stands: the latest one not rejected (awaiting its review, or confirmed), if any.
CREATE FUNCTION case_delivery(p_application uuid) RETURNS procedure_delivery
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT d.* FROM procedure_delivery d
     WHERE d.application_id = p_application
       AND NOT EXISTS (SELECT 1 FROM procedure_delivery_review r WHERE r.delivery_id = d.id AND r.decision = 'REJECTED')
     ORDER BY d.recorded_at DESC, d.id DESC LIMIT 1
$$;

CREATE FUNCTION case_collected(p_application uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM procedure_delivery_review r WHERE r.application_id = p_application AND r.decision = 'CONFIRMED')
$$;

-- Whether p_actor is the applicant or a person of the case.
CREATE FUNCTION case_party_actor(p_application uuid, p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM application a WHERE a.id = p_application AND a.applicant_id = p_actor)
        OR EXISTS (SELECT 1 FROM case_person cp WHERE cp.application_id = p_application AND cp.account_id = p_actor)
$$;

-- Why the case's collection cannot be recorded now, for this actor; null when it can. The case first, then the actor.
CREATE FUNCTION procedure_delivery_problem(p_application uuid, p_actor uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    a application;
    notice issued_document;
BEGIN
    SELECT * INTO a FROM application WHERE id = p_application;
    IF a.id IS NULL OR NOT procedure_readable(a.id, p_actor) THEN
        RETURN 'CASE_NOT_FOUND';
    END IF;
    IF coalesce((application_procedure(a.id) ->> 'delivery')::boolean, false) IS NOT TRUE THEN
        RETURN 'DELIVERY_NOT_REQUIRED';
    END IF;
    IF (case_registered_inscription(a.id)).id IS NULL THEN
        RETURN 'CASE_NOT_REGISTERED';
    END IF;
    IF case_collected(a.id) THEN
        RETURN 'ALREADY_COLLECTED';
    END IF;
    IF (case_delivery(a.id)).id IS NOT NULL THEN
        RETURN 'AWAITING_CONFIRMATION';
    END IF;
    notice := case_registration_notice(a.id);
    IF notice.id IS NULL OR notice.status <> 'VALID' THEN
        RETURN 'NOTICE_NOT_ISSUED';
    END IF;
    IF NOT holds_at(p_actor, 'procedure.delivery.record', a.office_id) THEN
        RETURN 'DELIVERY_NOT_PERMITTED';
    END IF;
    IF case_party_actor(a.id, p_actor) THEN
        RETURN 'RECORDER_IS_PARTY';
    END IF;
    RETURN NULL;
END;
$$;

-- Why p_actor cannot confirm (p_decision CONFIRMED) or reject (REJECTED) the case's recorded handover now; null when
-- they can. A second officer confirms, never the recorder; either may reject a wrong record.
CREATE FUNCTION procedure_delivery_review_problem(p_application uuid, p_actor uuid, p_decision text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    a application;
    d procedure_delivery;
BEGIN
    SELECT * INTO a FROM application WHERE id = p_application;
    IF a.id IS NULL OR NOT procedure_readable(a.id, p_actor) THEN
        RETURN 'CASE_NOT_FOUND';
    END IF;
    IF case_collected(a.id) THEN
        RETURN 'ALREADY_COLLECTED';
    END IF;
    d := case_delivery(a.id);
    IF d.id IS NULL THEN
        RETURN 'DELIVERY_NOT_RECORDED';
    END IF;
    IF NOT holds_at(p_actor, 'procedure.delivery.record', a.office_id) THEN
        RETURN 'DELIVERY_NOT_PERMITTED';
    END IF;
    IF case_party_actor(a.id, p_actor) THEN
        RETURN 'RECORDER_IS_PARTY';
    END IF;
    IF p_decision = 'CONFIRMED' THEN
        IF d.recorded_by = p_actor THEN
            RETURN 'CONFIRMER_IS_RECORDER';
        END IF;
        IF (case_registration_notice(a.id)).status IS DISTINCT FROM 'VALID' THEN
            RETURN 'NOTICE_NOT_ISSUED';
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

-- An identity number as compared: case and spaces forgiven.
CREATE FUNCTION identity_compared(p_number text) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT upper(regexp_replace(coalesce(p_number, ''), '\s', '', 'g'))
$$;

-- Records the handover of a registered case's notice (§6). A holder collects in person, presenting the identity the
-- register holds for them now; a representative presents their own identity and the reference of their authority
-- document. The record awaits a second officer's confirmation.
CREATE FUNCTION procedure_delivery_record(p_application uuid, p_delivered_on date, p_recipient_kind text, p_holder uuid,
                                          p_recipient_name text, p_identity_kind text, p_identity_number text,
                                          p_authority_reference text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    actor   uuid := current_actor();
    a       application;
    i       inscription;
    holder  register_party;
    problem text;
    v_name  text;
    v_kind  text := upper(btrim(coalesce(p_identity_kind, '')));
    v_no    text := btrim(coalesce(p_identity_number, ''));
    v_id    uuid;
BEGIN
    -- One handover record at a time per case: concurrent recordings and reviews serialise on the case.
    SELECT * INTO a FROM application WHERE application.id = p_application FOR UPDATE;
    problem := procedure_delivery_problem(p_application, actor);
    IF problem IS NOT NULL THEN
        PERFORM procedure_refuse(problem);
    END IF;
    i := case_registered_inscription(a.id);
    IF p_delivered_on IS NULL OR p_delivered_on > current_date OR p_delivered_on < (i.registered_at AT TIME ZONE 'UTC')::date THEN
        PERFORM procedure_refuse('DELIVERY_DATE_INVALID');
    END IF;
    IF p_recipient_kind IS NULL OR p_recipient_kind NOT IN ('HOLDER', 'REPRESENTATIVE') THEN
        PERFORM procedure_refuse('RECIPIENT_KIND_INVALID');
    END IF;
    SELECT p.* INTO holder FROM inscription_current_holders(i.id) h JOIN register_party p ON p.id = h.party_id
     WHERE h.party_id = p_holder LIMIT 1;
    IF holder.id IS NULL THEN
        PERFORM procedure_refuse('RECIPIENT_NOT_HOLDER');
    END IF;
    IF v_kind !~ '^[A-Z_]{2,40}$' OR length(v_no) NOT BETWEEN 2 AND 64 THEN
        PERFORM procedure_refuse('RECIPIENT_IDENTITY_REQUIRED');
    END IF;
    IF p_recipient_kind = 'HOLDER' THEN
        IF v_kind <> upper(holder.identity_kind) OR identity_compared(v_no) <> identity_compared(holder.identity_number) THEN
            PERFORM procedure_refuse('RECIPIENT_IDENTITY_MISMATCH');
        END IF;
        IF p_authority_reference IS NOT NULL AND btrim(p_authority_reference) <> '' THEN
            PERFORM procedure_refuse('AUTHORITY_NOT_EXPECTED');
        END IF;
        v_name := holder.full_name;
    ELSE
        v_name := btrim(coalesce(p_recipient_name, ''));
        IF length(v_name) NOT BETWEEN 2 AND 200 THEN
            PERFORM procedure_refuse('RECIPIENT_NAME_REQUIRED');
        END IF;
        IF length(btrim(coalesce(p_authority_reference, ''))) NOT BETWEEN 3 AND 200 THEN
            PERFORM procedure_refuse('AUTHORITY_REQUIRED');
        END IF;
        -- A representative is someone else: never the holder's own identity, which is a collection in person.
        IF v_kind = upper(holder.identity_kind) AND identity_compared(v_no) = identity_compared(holder.identity_number) THEN
            PERFORM procedure_refuse('REPRESENTATIVE_IS_HOLDER');
        END IF;
    END IF;
    INSERT INTO procedure_delivery (application_id, office_id, inscription_id, notice_id, delivered_on, recipient_kind,
                                    holder_party_id, recipient_name, identity_kind, identity_number, authority_reference, recorded_by)
    VALUES (a.id, a.office_id, i.id, (case_registration_notice(a.id)).id, p_delivered_on, p_recipient_kind, holder.id, v_name, v_kind,
            v_no, CASE WHEN p_recipient_kind = 'REPRESENTATIVE' THEN btrim(p_authority_reference) END, actor)
    RETURNING procedure_delivery.id INTO v_id;
    RETURN v_id;
END;
$$;

-- A second counter officer confirms the recorded handover: they type the number of the identity they see presented,
-- and it must be the one recorded. Then, and only then, the case is collected.
CREATE FUNCTION procedure_delivery_confirm(p_application uuid, p_identity_number text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    actor   uuid := current_actor();
    d       procedure_delivery;
    problem text;
BEGIN
    PERFORM 1 FROM application WHERE application.id = p_application FOR UPDATE;
    problem := procedure_delivery_review_problem(p_application, actor, 'CONFIRMED');
    IF problem IS NOT NULL THEN
        PERFORM procedure_refuse(problem);
    END IF;
    IF length(btrim(coalesce(p_identity_number, ''))) NOT BETWEEN 2 AND 64 THEN
        PERFORM procedure_refuse('RECIPIENT_IDENTITY_REQUIRED');
    END IF;
    d := case_delivery(p_application);
    IF identity_compared(p_identity_number) <> identity_compared(d.identity_number) THEN
        PERFORM procedure_refuse('CONFIRMATION_MISMATCH');
    END IF;
    INSERT INTO procedure_delivery_review (delivery_id, application_id, decision, reviewed_by)
    VALUES (d.id, p_application, 'CONFIRMED', actor);
    RETURN d.id;
END;
$$;

-- Either counter officer rejects a wrong record, with a reason; the handover is then recorded again.
CREATE FUNCTION procedure_delivery_reject(p_application uuid, p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
DECLARE
    actor   uuid := current_actor();
    d       procedure_delivery;
    problem text;
BEGIN
    PERFORM 1 FROM application WHERE application.id = p_application FOR UPDATE;
    problem := procedure_delivery_review_problem(p_application, actor, 'REJECTED');
    IF problem IS NOT NULL THEN
        PERFORM procedure_refuse(problem);
    END IF;
    IF length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 10 AND 500 THEN
        PERFORM procedure_refuse('REASON_REQUIRED');
    END IF;
    d := case_delivery(p_application);
    INSERT INTO procedure_delivery_review (delivery_id, application_id, decision, reason, reviewed_by)
    VALUES (d.id, p_application, 'REJECTED', btrim(p_reason), actor);
    RETURN d.id;
END;
$$;

-- The registration, the notice and the collection of a case, for its readers (V32). The holders are named with the kind of
-- identity the register holds now, never its number: the officer types the number the recipient presents. The record
-- is read back without the number presented either, so the second officer types it unaided.
CREATE FUNCTION procedure_case_collection(p_application uuid)
RETURNS TABLE (kind text, title_number text, inscription_number int, registered_at timestamptz, delivery_required boolean,
               notice_number text, notice_status text, notice_issued_at timestamptz, may_issue_notice boolean, holders jsonb,
               delivery_status text, delivered_on date, recipient_kind text, recipient_name text, recipient_identity_kind text,
               holder_name text, authority_reference text, delivery_recorded_by_name text, delivery_recorded_at timestamptz,
               delivery_confirmed_by_name text, delivery_confirmed_at timestamptz, rejected_records int,
               delivery_problem text, confirm_problem text, reject_problem text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT i.kind, t.number, i.number, i.registered_at,
           coalesce((application_procedure(a.id) ->> 'delivery')::boolean, false),
           n.number, n.status, n.issued_at,
           (n.id IS NULL OR n.status <> 'VALID') AND holds_at(current_actor(), 'procedure.delivery.record', a.office_id)
               AND registration_notice_issuer(a.id, current_actor()),
           coalesce((SELECT jsonb_agg(jsonb_build_object('party', p.id, 'name', p.full_name, 'identityKind', p.identity_kind,
                                                         'interest', h.interest, 'shareNum', h.share_num, 'shareDen', h.share_den)
                                      ORDER BY p.full_name, h.interest)
                       FROM inscription_current_holders(i.id) h JOIN register_party p ON p.id = h.party_id), '[]'::jsonb),
           CASE WHEN d.id IS NULL THEN NULL WHEN r.delivery_id IS NULL THEN 'PENDING' ELSE 'CONFIRMED' END,
           d.delivered_on, d.recipient_kind, d.recipient_name, d.identity_kind, hp.full_name, d.authority_reference, u.display_name,
           d.recorded_at, ru.display_name, r.reviewed_at,
           (SELECT count(*)::int FROM procedure_delivery_review x WHERE x.application_id = a.id AND x.decision = 'REJECTED'),
           procedure_delivery_problem(a.id, current_actor()),
           procedure_delivery_review_problem(a.id, current_actor(), 'CONFIRMED'),
           procedure_delivery_review_problem(a.id, current_actor(), 'REJECTED')
      FROM application a
      JOIN LATERAL case_registered_inscription(a.id) i ON i.id IS NOT NULL
      JOIN land_title t ON t.id = coalesce(i.title_id, i.new_title_id)
      LEFT JOIN LATERAL case_registration_notice(a.id) n ON n.id IS NOT NULL
      LEFT JOIN LATERAL case_delivery(a.id) d ON d.id IS NOT NULL
      LEFT JOIN procedure_delivery_review r ON r.delivery_id = d.id AND r.decision = 'CONFIRMED'
      LEFT JOIN register_party hp ON hp.id = d.holder_party_id
      LEFT JOIN app_user u ON u.id = d.recorded_by
      LEFT JOIN app_user ru ON ru.id = r.reviewed_by
     WHERE a.id = p_application AND procedure_readable(a.id, current_actor())
$$;

-- The applicant's statuses after the decision (§6): registered, notice issued, collected (once confirmed); read from the
-- records.
DROP FUNCTION application_registration(uuid);
CREATE FUNCTION application_registration(p_application uuid)
RETURNS TABLE (title_number text, registered_at timestamptz, kind text, notice_number text, notice_issued_at timestamptz,
               collected_on date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, snigf, public, pg_temp AS $$
    SELECT t.number, i.registered_at, i.kind,
           CASE WHEN n.status = 'VALID' THEN n.number END, CASE WHEN n.status = 'VALID' THEN n.issued_at END,
           (SELECT d.delivered_on FROM procedure_delivery_review r JOIN procedure_delivery d ON d.id = r.delivery_id
             WHERE r.application_id = a.id AND r.decision = 'CONFIRMED')
      FROM application a
      JOIN inscription i ON i.application_id = a.id AND i.status = 'REGISTERED'
      JOIN land_title t ON t.id = i.title_id
      LEFT JOIN LATERAL case_registration_notice(a.id) n ON n.id IS NOT NULL
     WHERE a.id = p_application
       AND (a.applicant_id = current_actor() OR procedure_readable(a.id, current_actor())
            OR holds_at(current_actor(), 'register.read', a.office_id))
$$;

-- --- Audit subjects: the collection belongs to its case and its title ----------------------------------------------

DO $subjects$
DECLARE
    body text := pg_get_functiondef('audit_subjects(text, uuid)'::regprocedure);
BEGIN
    IF position('PROCEDURE_DELIVERY' IN body) = 0 THEN
        body := replace(body, $old$        ELSE NULL$old$, $new$        WHEN p_type = 'PROCEDURE_DELIVERY' THEN
            (SELECT jsonb_build_array(audit_subject('APPLICATION', a.id, a.office_id), audit_subject('LAND_TITLE', t.id, t.office_id))
               FROM procedure_delivery d JOIN application a ON a.id = d.application_id JOIN inscription i ON i.id = d.inscription_id
               JOIN land_title t ON t.id = coalesce(i.title_id, i.new_title_id) WHERE d.id = p_id)
        ELSE NULL$new$);
        EXECUTE body;
    END IF;
END;
$subjects$;

-- --- Row-level security and grants ---------------------------------------------------------------------------------

ALTER TABLE procedure_delivery ENABLE ROW LEVEL SECURITY;
CREATE POLICY procedure_delivery_read ON procedure_delivery FOR SELECT TO snigf_app
    USING (procedure_readable(application_id, current_actor()));
ALTER TABLE procedure_delivery_review ENABLE ROW LEVEL SECURITY;
CREATE POLICY procedure_delivery_review_read ON procedure_delivery_review FOR SELECT TO snigf_app
    USING (procedure_readable(application_id, current_actor()));

REVOKE ALL ON procedure_delivery, procedure_delivery_review FROM PUBLIC;
GRANT SELECT ON procedure_delivery, procedure_delivery_review TO snigf_app;
REVOKE ALL ON FUNCTION case_registered_inscription(uuid), inscription_current_holders(uuid), registration_notice_issuer(uuid, uuid),
    registration_notice_facts(uuid), registration_notice_expected(uuid), issued_document_notice_guard(),
    case_registration_notice(uuid), case_delivery(uuid), case_collected(uuid), case_party_actor(uuid, uuid),
    procedure_delivery_problem(uuid, uuid), procedure_delivery_review_problem(uuid, uuid, text), identity_compared(text),
    procedure_delivery_record(uuid, date, text, uuid, text, text, text, text), procedure_delivery_confirm(uuid, text),
    procedure_delivery_reject(uuid, text), procedure_case_collection(uuid), application_registration(uuid) FROM PUBLIC;
-- The notice's policies call registration_notice_issuer() as the application's role, and its guard, running as the
-- application's role too, registration_notice_expected(); nothing else of the register is theirs to call.
GRANT EXECUTE ON FUNCTION registration_notice_issuer(uuid, uuid), registration_notice_expected(uuid), registration_notice_facts(uuid),
    procedure_delivery_record(uuid, date, text, uuid, text, text, text, text), procedure_delivery_confirm(uuid, text),
    procedure_delivery_reject(uuid, text), procedure_case_collection(uuid), application_registration(uuid) TO snigf_app;
