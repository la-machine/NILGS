-- SNIGF/NILGS - Copyright (c) 2026 FLYT.
-- Author: Pythagore.
-- A person's name is written as the person is called (the owner's decision of 28 Nov 2026): no "DEMO" is required in a
-- name any more, nor added to one. What identifies a person stays visibly fictitious: an identity number still contains
-- "DEMO" (case_person_identity, procedure_objection, register_party), so no real identity document number is ever kept
-- in this demonstration, whose records are never deleted. Professional registration numbers, catalogue names, references
-- and documents keep their DEMO marks.
--
-- The three name constraints are replaced by length-only ones; the five functions that checked a name are replaced as
-- they stand, with only the name's condition taken out (and the deposit no longer prefixes "DEMO " to the applicant's
-- name, unless it is too short to be one).

SET search_path = snigf, public;

ALTER TABLE case_person_identity DROP CONSTRAINT case_person_identity_full_name_check;
ALTER TABLE case_person_identity ADD CONSTRAINT case_person_identity_full_name_check
    CHECK (length(btrim(full_name)) BETWEEN 3 AND 200);

ALTER TABLE procedure_objection DROP CONSTRAINT procedure_objection_objector_name_check;
ALTER TABLE procedure_objection ADD CONSTRAINT procedure_objection_objector_name_check
    CHECK (length(btrim(objector_name)) BETWEEN 3 AND 200);

ALTER TABLE register_party DROP CONSTRAINT register_party_full_name_check;
ALTER TABLE register_party ADD CONSTRAINT register_party_full_name_check
    CHECK (length(btrim(full_name)) BETWEEN 3 AND 200);

CREATE OR REPLACE FUNCTION case_declaration_problems(p jsonb)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'snigf', 'public', 'pg_temp'
AS $function$
DECLARE
    problems   text[] := ARRAY[]::text[];
    x          jsonb;
    refs       text[] := ARRAY[]::text[];
    owners     text[] := ARRAY[]::text[];
    reps       text[] := ARRAY[]::text[];
    applicant  text;
    applicants int := 0;
    capacity   text;
    covered    text[] := ARRAY[]::text[];
    mandated   text[] := ARRAY[]::text[];
    shared     text[] := ARRAY[]::text[];
    others     int;
BEGIN
    IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
        RETURN ARRAY['DECLARATION_REQUIRED'];
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p) k WHERE k NOT IN ('capacity', 'persons', 'shares', 'mandates')) THEN
        problems := problems || 'DECLARATION_UNKNOWN_KEY'::text;
    END IF;
    capacity := p ->> 'capacity';
    IF capacity IS NULL OR capacity NOT IN ('SELF', 'ON_BEHALF_OF_ONE', 'ON_BEHALF_OF_SEVERAL') THEN
        problems := problems || 'CAPACITY_INVALID'::text;
    END IF;
    IF jsonb_typeof(p -> 'persons') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'persons') NOT BETWEEN 1 AND 20 THEN
        RETURN problems || 'PERSONS_REQUIRED'::text;
    END IF;

    FOR x IN SELECT value FROM jsonb_array_elements(p -> 'persons') LOOP
        IF jsonb_typeof(x) <> 'object' OR coalesce(x ->> 'ref', '') !~ '^[a-z][a-z0-9]{0,15}$' THEN
            problems := problems || 'PERSON_INVALID'::text;
            CONTINUE;
        END IF;
        IF (x ->> 'ref') = ANY (refs) THEN
            problems := problems || ('PERSON_DUPLICATE:' || (x ->> 'ref'));
            CONTINUE;
        END IF;
        refs := refs || (x ->> 'ref');
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(x) k
                    WHERE k NOT IN ('ref', 'kind', 'roles', 'fullName', 'identityKind', 'identityNumber', 'phone', 'postalAddress'))
           OR coalesce(x ->> 'kind', '') NOT IN ('NATURAL_PERSON', 'LEGAL_PERSON')
           OR length(btrim(coalesce(x ->> 'fullName', ''))) NOT BETWEEN 3 AND 200
           OR coalesce(x ->> 'identityKind', '') !~ '^[A-Z_]{2,40}$'
           OR length(btrim(coalesce(x ->> 'identityNumber', ''))) NOT BETWEEN 5 AND 64 OR (x ->> 'identityNumber') NOT LIKE '%DEMO%'
           OR (x ->> 'phone' IS NOT NULL AND (x ->> 'phone') !~ '^\+?[0-9 ]{6,20}$')
           OR (x ->> 'postalAddress' IS NOT NULL AND length(btrim(x ->> 'postalAddress')) NOT BETWEEN 5 AND 300)
           OR jsonb_typeof(x -> 'roles') IS DISTINCT FROM 'array' OR jsonb_array_length(x -> 'roles') = 0
           OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(x -> 'roles') r WHERE r NOT IN ('APPLICANT', 'REPRESENTATIVE', 'INTENDED_OWNER'))
           OR (SELECT count(*) <> count(DISTINCT r) FROM jsonb_array_elements_text(x -> 'roles') r) THEN
            problems := problems || ('PERSON_INVALID:' || (x ->> 'ref'));
            CONTINUE;
        END IF;
        IF (x -> 'roles') ? 'APPLICANT' THEN
            applicants := applicants + 1;
            applicant := x ->> 'ref';
            IF x ->> 'phone' IS NULL THEN
                problems := problems || 'PHONE_REQUIRED'::text;
            END IF;
        END IF;
        IF (x -> 'roles') ? 'INTENDED_OWNER' THEN
            owners := owners || (x ->> 'ref');
        END IF;
        IF (x -> 'roles') ? 'REPRESENTATIVE' THEN
            reps := reps || (x ->> 'ref');
        END IF;
    END LOOP;
    IF applicants <> 1 THEN
        problems := problems || 'APPLICANT_REQUIRED'::text;
    END IF;
    IF cardinality(owners) = 0 THEN
        problems := problems || 'OWNER_REQUIRED'::text;
    END IF;
    others := cardinality(array_remove(owners, applicant));
    -- The capacity says whom the applicant applies for; the roles must say the same, explicitly.
    IF applicants = 1 AND capacity IS NOT NULL AND (
           (capacity = 'SELF' AND (NOT applicant = ANY (owners) OR others > 0 OR applicant = ANY (reps)))
        OR (capacity = 'ON_BEHALF_OF_ONE' AND (NOT applicant = ANY (reps) OR others <> 1))
        OR (capacity = 'ON_BEHALF_OF_SEVERAL' AND (NOT applicant = ANY (reps) OR others < 2))) THEN
        problems := problems || 'CAPACITY_MISMATCH'::text;
    END IF;

    -- Mandates: one per representative, of intended owners other than themselves.
    IF p -> 'mandates' IS NOT NULL AND jsonb_typeof(p -> 'mandates') <> 'array' THEN
        problems := problems || 'MANDATE_INVALID'::text;
    ELSE
        FOR x IN SELECT value FROM jsonb_array_elements(coalesce(p -> 'mandates', '[]')) LOOP
            IF jsonb_typeof(x) <> 'object'
               OR EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('representative', 'represents', 'scope'))
               OR NOT coalesce(x ->> 'representative', '') = ANY (reps)
               OR coalesce(x ->> 'scope', '') NOT IN ('APPLY', 'APPLY_AND_COLLECT')
               OR jsonb_typeof(x -> 'represents') IS DISTINCT FROM 'array' OR jsonb_array_length(x -> 'represents') = 0
               OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(x -> 'represents') r
                           WHERE NOT r = ANY (owners) OR r = x ->> 'representative') THEN
                problems := problems || 'MANDATE_INVALID'::text;
                CONTINUE;
            END IF;
            IF (x ->> 'representative') = ANY (mandated) THEN
                problems := problems || ('MANDATE_DUPLICATE:' || (x ->> 'representative'));
                CONTINUE;
            END IF;
            mandated := mandated || (x ->> 'representative');
            covered := covered || ARRAY(SELECT jsonb_array_elements_text(x -> 'represents'));
        END LOOP;
    END IF;
    problems := problems || ARRAY(SELECT 'REPRESENTATIVE_WITHOUT_MANDATE:' || r FROM unnest(reps) r WHERE NOT r = ANY (mandated) ORDER BY r);
    problems := problems || ARRAY(SELECT 'MANDATE_MISSING:' || o FROM unnest(owners) o
                                   WHERE o IS DISTINCT FROM applicant AND NOT o = ANY (covered) ORDER BY o);

    -- Shares: every owner has one, nobody else does, exact fractions totalling one; never an equal split by default.
    IF jsonb_typeof(p -> 'shares') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'shares') = 0 THEN
        problems := problems || 'SHARES_REQUIRED'::text;
    ELSE
        FOR x IN SELECT value FROM jsonb_array_elements(p -> 'shares') LOOP
            IF jsonb_typeof(x) <> 'object' OR NOT coalesce(x ->> 'person', '') = ANY (owners)
               OR coalesce(x ->> 'interest', '') NOT IN ('OWNERSHIP', 'CO_OWNERSHIP', 'USUFRUCT', 'BARE_OWNERSHIP')
               OR jsonb_typeof(x -> 'shareNum') IS DISTINCT FROM 'number' OR jsonb_typeof(x -> 'shareDen') IS DISTINCT FROM 'number'
               OR (x ->> 'shareNum') !~ '^[0-9]+$' OR (x ->> 'shareDen') !~ '^[0-9]+$'
               OR (x ->> 'shareNum')::numeric < 1 OR (x ->> 'shareDen')::numeric < 1 OR (x ->> 'shareDen')::numeric > 1000000
               OR (x ->> 'shareNum')::numeric > (x ->> 'shareDen')::numeric THEN
                problems := problems || 'SHARE_INVALID'::text;
                CONTINUE;
            END IF;
            shared := shared || (x ->> 'person');
        END LOOP;
        IF NOT 'SHARE_INVALID' = ANY (problems) THEN
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'shares') s GROUP BY s ->> 'person', s ->> 'interest' HAVING count(*) > 1) THEN
                problems := problems || 'SHARE_INVALID'::text;
            ELSIF holder_rights_problem(p -> 'shares') IS NOT NULL THEN
                problems := problems || holder_rights_problem(p -> 'shares');
            END IF;
        END IF;
        problems := problems || ARRAY(SELECT 'OWNER_WITHOUT_SHARE:' || o FROM unnest(owners) o WHERE NOT o = ANY (shared) ORDER BY o);
    END IF;
    RETURN problems;
END;
$function$;

CREATE OR REPLACE FUNCTION case_declaration_problems(p jsonb, p_procedure text)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'snigf', 'public', 'pg_temp'
AS $function$
DECLARE
    problems   text[] := ARRAY[]::text[];
    x          jsonb;
    refs       text[] := ARRAY[]::text[];
    transferors text[] := ARRAY[]::text[];
    transferees text[] := ARRAY[]::text[];
    reps       text[] := ARRAY[]::text[];
    applicant  text;
    applicants int := 0;
    capacity   text;
    mandated   text[] := ARRAY[]::text[];
    shared     text[] := ARRAY[]::text[];
    represented int := 0;
BEGIN
    IF p_procedure IS DISTINCT FROM 'B' THEN
        RETURN case_declaration_problems(p);
    END IF;
    IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
        RETURN ARRAY['DECLARATION_REQUIRED'];
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p) k WHERE k NOT IN ('capacity', 'persons', 'shares', 'mandates')) THEN
        problems := problems || 'DECLARATION_UNKNOWN_KEY'::text;
    END IF;
    capacity := p ->> 'capacity';
    IF capacity IS NULL OR capacity NOT IN ('SELF', 'ON_BEHALF_OF_ONE', 'ON_BEHALF_OF_SEVERAL') THEN
        problems := problems || 'CAPACITY_INVALID'::text;
    END IF;
    IF jsonb_typeof(p -> 'persons') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'persons') NOT BETWEEN 1 AND 20 THEN
        RETURN problems || 'PERSONS_REQUIRED'::text;
    END IF;

    FOR x IN SELECT value FROM jsonb_array_elements(p -> 'persons') LOOP
        IF jsonb_typeof(x) <> 'object' OR coalesce(x ->> 'ref', '') !~ '^[a-z][a-z0-9]{0,15}$' THEN
            problems := problems || 'PERSON_INVALID'::text;
            CONTINUE;
        END IF;
        IF (x ->> 'ref') = ANY (refs) THEN
            problems := problems || ('PERSON_DUPLICATE:' || (x ->> 'ref'));
            CONTINUE;
        END IF;
        refs := refs || (x ->> 'ref');
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(x) k
                    WHERE k NOT IN ('ref', 'kind', 'roles', 'fullName', 'identityKind', 'identityNumber', 'phone', 'postalAddress'))
           OR coalesce(x ->> 'kind', '') NOT IN ('NATURAL_PERSON', 'LEGAL_PERSON')
           OR length(btrim(coalesce(x ->> 'fullName', ''))) NOT BETWEEN 3 AND 200
           OR coalesce(x ->> 'identityKind', '') !~ '^[A-Z_]{2,40}$'
           OR length(btrim(coalesce(x ->> 'identityNumber', ''))) NOT BETWEEN 5 AND 64 OR (x ->> 'identityNumber') NOT LIKE '%DEMO%'
           OR (x ->> 'phone' IS NOT NULL AND (x ->> 'phone') !~ '^\+?[0-9 ]{6,20}$')
           OR (x ->> 'postalAddress' IS NOT NULL AND length(btrim(x ->> 'postalAddress')) NOT BETWEEN 5 AND 300)
           OR jsonb_typeof(x -> 'roles') IS DISTINCT FROM 'array' OR jsonb_array_length(x -> 'roles') = 0
           OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(x -> 'roles') r WHERE r NOT IN ('APPLICANT', 'REPRESENTATIVE', 'TRANSFEROR', 'TRANSFEREE'))
           OR (SELECT count(*) <> count(DISTINCT r) FROM jsonb_array_elements_text(x -> 'roles') r) THEN
            problems := problems || ('PERSON_INVALID:' || (x ->> 'ref'));
            CONTINUE;
        END IF;
        IF (x -> 'roles') ? 'TRANSFEROR' AND (x -> 'roles') ? 'TRANSFEREE' THEN
            problems := problems || ('TRANSFEROR_AND_TRANSFEREE:' || (x ->> 'ref'));
            CONTINUE;
        END IF;
        IF (x -> 'roles') ? 'APPLICANT' THEN
            applicants := applicants + 1;
            applicant := x ->> 'ref';
            IF x ->> 'phone' IS NULL THEN
                problems := problems || 'PHONE_REQUIRED'::text;
            END IF;
        END IF;
        IF (x -> 'roles') ? 'TRANSFEROR' THEN
            transferors := transferors || (x ->> 'ref');
        END IF;
        IF (x -> 'roles') ? 'TRANSFEREE' THEN
            transferees := transferees || (x ->> 'ref');
        END IF;
        IF (x -> 'roles') ? 'REPRESENTATIVE' THEN
            reps := reps || (x ->> 'ref');
        END IF;
    END LOOP;
    IF applicants <> 1 THEN
        problems := problems || 'APPLICANT_REQUIRED'::text;
    END IF;
    IF cardinality(transferors) = 0 THEN
        problems := problems || 'TRANSFEROR_REQUIRED'::text;
    END IF;
    IF cardinality(transferees) = 0 THEN
        problems := problems || 'TRANSFEREE_REQUIRED'::text;
    END IF;

    -- Mandates: one per representative, of transferors or transferees other than themselves.
    IF p -> 'mandates' IS NOT NULL AND jsonb_typeof(p -> 'mandates') <> 'array' THEN
        problems := problems || 'MANDATE_INVALID'::text;
    ELSE
        FOR x IN SELECT value FROM jsonb_array_elements(coalesce(p -> 'mandates', '[]')) LOOP
            IF jsonb_typeof(x) <> 'object'
               OR EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('representative', 'represents', 'scope'))
               OR NOT coalesce(x ->> 'representative', '') = ANY (reps)
               OR coalesce(x ->> 'scope', '') NOT IN ('APPLY', 'APPLY_AND_COLLECT')
               OR jsonb_typeof(x -> 'represents') IS DISTINCT FROM 'array' OR jsonb_array_length(x -> 'represents') = 0
               OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(x -> 'represents') r
                           WHERE NOT (r = ANY (transferors) OR r = ANY (transferees)) OR r = x ->> 'representative') THEN
                problems := problems || 'MANDATE_INVALID'::text;
                CONTINUE;
            END IF;
            IF (x ->> 'representative') = ANY (mandated) THEN
                problems := problems || ('MANDATE_DUPLICATE:' || (x ->> 'representative'));
                CONTINUE;
            END IF;
            mandated := mandated || (x ->> 'representative');
            IF (x ->> 'representative') = applicant THEN
                represented := (SELECT count(DISTINCT r) FROM jsonb_array_elements_text(x -> 'represents') r);
            END IF;
        END LOOP;
    END IF;
    problems := problems || ARRAY(SELECT 'REPRESENTATIVE_WITHOUT_MANDATE:' || r FROM unnest(reps) r WHERE NOT r = ANY (mandated) ORDER BY r);
    IF applicants = 1 AND capacity IS NOT NULL AND (
           (capacity = 'SELF' AND (NOT (applicant = ANY (transferors) OR applicant = ANY (transferees)) OR applicant = ANY (reps)))
        OR (capacity = 'ON_BEHALF_OF_ONE' AND (NOT applicant = ANY (reps) OR represented <> 1))
        OR (capacity = 'ON_BEHALF_OF_SEVERAL' AND (NOT applicant = ANY (reps) OR represented < 2))) THEN
        problems := problems || 'CAPACITY_MISMATCH'::text;
    END IF;

    -- Shares: the transferees', exact fractions totalling one, as the deed gives them; nobody else has one.
    IF jsonb_typeof(p -> 'shares') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'shares') = 0 THEN
        problems := problems || 'SHARES_REQUIRED'::text;
    ELSE
        FOR x IN SELECT value FROM jsonb_array_elements(p -> 'shares') LOOP
            IF jsonb_typeof(x) <> 'object' OR NOT coalesce(x ->> 'person', '') = ANY (transferees)
               OR coalesce(x ->> 'interest', '') NOT IN ('OWNERSHIP', 'CO_OWNERSHIP', 'USUFRUCT', 'BARE_OWNERSHIP')
               OR jsonb_typeof(x -> 'shareNum') IS DISTINCT FROM 'number' OR jsonb_typeof(x -> 'shareDen') IS DISTINCT FROM 'number'
               OR (x ->> 'shareNum') !~ '^[0-9]+$' OR (x ->> 'shareDen') !~ '^[0-9]+$'
               OR (x ->> 'shareNum')::numeric < 1 OR (x ->> 'shareDen')::numeric < 1 OR (x ->> 'shareDen')::numeric > 1000000
               OR (x ->> 'shareNum')::numeric > (x ->> 'shareDen')::numeric THEN
                problems := problems || 'SHARE_INVALID'::text;
                CONTINUE;
            END IF;
            shared := shared || (x ->> 'person');
        END LOOP;
        IF NOT 'SHARE_INVALID' = ANY (problems) THEN
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'shares') s GROUP BY s ->> 'person', s ->> 'interest' HAVING count(*) > 1) THEN
                problems := problems || 'SHARE_INVALID'::text;
            ELSIF holder_rights_problem(p -> 'shares') IS NOT NULL THEN
                problems := problems || holder_rights_problem(p -> 'shares');
            END IF;
        END IF;
        problems := problems || ARRAY(SELECT 'OWNER_WITHOUT_SHARE:' || o FROM unnest(transferees) o WHERE NOT o = ANY (shared) ORDER BY o);
    END IF;
    RETURN problems;
END;
$function$;

CREATE OR REPLACE FUNCTION case_identity_record(p_person uuid, p_identity jsonb, p_source_file uuid, p_source_version uuid, p_supersedes uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'snigf', 'public', 'pg_temp'
AS $function$
DECLARE
    actor    uuid := current_actor();
    cp       case_person;
    latest   case_person_identity;
    problem  text;
    new_id   uuid;
BEGIN
    SELECT * INTO cp FROM case_person WHERE id = p_person;
    IF cp.id IS NULL THEN
        PERFORM procedure_refuse('PERSON_NOT_FOUND');
    END IF;
    PERFORM 1 FROM application WHERE id = cp.application_id FOR UPDATE;
    problem := case_party_actor_problem(cp.application_id, 'application.party.record', actor);
    IF problem IS NOT NULL THEN
        PERFORM procedure_refuse(problem);
    END IF;
    latest := case_identity_latest(cp.id);
    IF p_supersedes IS DISTINCT FROM latest.id THEN
        PERFORM procedure_refuse('STALE_VERSION');
    END IF;
    IF latest.source = 'RECORDED' AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 2000) THEN
        PERFORM procedure_refuse('CORRECTION_REASON_REQUIRED');
    END IF;
    IF NOT case_source_valid(cp.application_id, 'IDENTITY_DOCUMENT', p_source_file, p_source_version) THEN
        PERFORM procedure_refuse('SOURCE_REQUIRED');
    END IF;
    IF p_identity IS NULL OR jsonb_typeof(p_identity) <> 'object'
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_identity) k WHERE k NOT IN ('fullName', 'identityKind', 'identityNumber', 'phone', 'postalAddress',
                                                                             'validUntil'))
       OR (p_identity ->> 'validUntil' IS NOT NULL AND NOT pg_input_is_valid(p_identity ->> 'validUntil', 'date'))
       OR length(btrim(coalesce(p_identity ->> 'fullName', ''))) NOT BETWEEN 3 AND 200
       OR coalesce(p_identity ->> 'identityKind', '') !~ '^[A-Z_]{2,40}$'
       OR length(btrim(coalesce(p_identity ->> 'identityNumber', ''))) NOT BETWEEN 5 AND 64 OR (p_identity ->> 'identityNumber') NOT LIKE '%DEMO%'
       OR (p_identity ->> 'phone' IS NOT NULL AND (p_identity ->> 'phone') !~ '^\+?[0-9 ]{6,20}$')
       OR (p_identity ->> 'postalAddress' IS NOT NULL AND length(btrim(p_identity ->> 'postalAddress')) NOT BETWEEN 5 AND 300) THEN
        PERFORM procedure_refuse('IDENTITY_INVALID');
    END IF;
    IF EXISTS (SELECT 1 FROM case_role r WHERE r.person_id = cp.id AND r.role = 'APPLICANT') AND p_identity ->> 'phone' IS NULL THEN
        PERFORM procedure_refuse('PHONE_REQUIRED');
    END IF;
    INSERT INTO case_person_identity (person_id, application_id, version_no, source, full_name, identity_kind, identity_number, phone,
                                      postal_address, valid_until, expired_at_transcription, source_file_id, source_version_id, entered_by,
                                      supersedes_id, correction_reason)
    VALUES (cp.id, cp.application_id, latest.version_no + 1, 'RECORDED', btrim(p_identity ->> 'fullName'), p_identity ->> 'identityKind',
            btrim(p_identity ->> 'identityNumber'), p_identity ->> 'phone', nullif(btrim(coalesce(p_identity ->> 'postalAddress', '')), ''),
            (p_identity ->> 'validUntil')::date, coalesce((p_identity ->> 'validUntil')::date < current_date, false),
            p_source_file, p_source_version, actor, latest.id, nullif(btrim(coalesce(p_reason, '')), ''))
    RETURNING id INTO new_id;
    RETURN new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION procedure_objection_add(p_application uuid, p_objector jsonb, p_statement text, p_files jsonb, p_client_key uuid)
 RETURNS TABLE(objection_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'snigf', 'public', 'pg_temp'
AS $function$
DECLARE
    actor     uuid := current_actor();
    a         application;
    pub       procedure_stage_record;
    notice    procedure_notice;
    prior     procedure_objection;
    given     jsonb := coalesce(p_objector, '{}'::jsonb);
    files     jsonb := coalesce(p_files, '[]'::jsonb);
    f         jsonb;
    new_id    uuid;
BEGIN
    SELECT * INTO a FROM application WHERE id = p_application;
    IF a.id IS NULL OR a.office_id IS NULL THEN
        PERFORM procedure_refuse('CASE_NOT_FOUND');
    END IF;
    IF NOT holds_at(actor, 'procedure.objection.record', a.office_id) THEN
        PERFORM procedure_refuse('PROCEDURE_FORBIDDEN');
    END IF;
    IF p_client_key IS NULL THEN
        PERFORM procedure_refuse('IDEMPOTENCY_KEY_REQUIRED');
    END IF;
    SELECT * INTO a FROM application WHERE id = p_application FOR UPDATE;
    SELECT * INTO prior FROM procedure_objection o
     WHERE o.application_id = a.id AND o.recorded_by = actor AND o.client_key = p_client_key;
    IF prior.id IS NOT NULL THEN
        IF prior.statement IS DISTINCT FROM btrim(p_statement) OR prior.objector_name IS DISTINCT FROM btrim(given ->> 'name') THEN
            PERFORM procedure_refuse('IDEMPOTENCY_KEY_REUSED');
        END IF;
        RETURN QUERY SELECT prior.id, true;
        RETURN;
    END IF;
    pub := procedure_stage_latest(a.id, 'PUBLICATION');
    SELECT * INTO notice FROM procedure_notice WHERE record_id = pub.id;
    IF pub.id IS NULL OR notice.id IS NULL THEN
        PERFORM procedure_refuse('NOTICE_NOT_PUBLISHED');
    END IF;
    -- An objection is received until the case is closed; one after the period is recorded, marked late (P3).
    IF a.state NOT IN ('UNDER_REVIEW', 'PENDING_DECISION', 'APPROVED') THEN
        PERFORM procedure_refuse('CASE_CLOSED');
    END IF;
    IF actor = a.applicant_id THEN
        PERFORM procedure_refuse('APPLICANT_CANNOT_RECORD');
    END IF;
    IF case_ever_assigned(a.id, actor) THEN
        PERFORM procedure_refuse('ASSIGNEE_CANNOT_RECORD');
    END IF;
    IF jsonb_typeof(given) <> 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(given) k) IS DISTINCT FROM ARRAY['identityKind', 'identityNumber', 'interest', 'name'] THEN
        PERFORM procedure_refuse('OBJECTOR_INVALID');
    END IF;
    IF NOT procedure_text_ok(given ->> 'name', 3, 200) THEN
        PERFORM procedure_refuse('OBJECTOR_NAME_INVALID');
    END IF;
    IF coalesce(given ->> 'identityKind', '') !~ '^[A-Z_]{2,40}$' OR NOT procedure_text_ok(given ->> 'identityNumber', 5, 64)
       OR (given ->> 'identityNumber') NOT LIKE '%DEMO%' THEN
        PERFORM procedure_refuse('OBJECTOR_IDENTITY_INVALID');
    END IF;
    IF coalesce(given ->> 'interest', '') NOT IN ('NEIGHBOUR', 'CLAIMANT', 'HEIR', 'CUSTOMARY_AUTHORITY', 'OTHER') THEN
        PERFORM procedure_refuse('OBJECTOR_INTEREST_INVALID');
    END IF;
    IF NOT procedure_text_ok(p_statement, 20, 4000) THEN
        PERFORM procedure_refuse('STATEMENT_REQUIRED');
    END IF;
    IF jsonb_typeof(files) <> 'array' OR jsonb_array_length(files) > 5 THEN
        PERFORM procedure_refuse('TOO_MANY_FILES');
    END IF;

    INSERT INTO procedure_objection (number, application_id, notice_id, office_id, objector_name, objector_identity_kind,
                                     objector_identity_number, objector_interest, statement, late, recorded_by, client_key)
    VALUES ('DEMO-OBJ-' || to_char(clock_timestamp() AT TIME ZONE 'Africa/Douala', 'YYYY') || '-' || lpad(nextval('procedure_objection_seq')::text, 6, '0'),
            a.id, notice.id, a.office_id, btrim(given ->> 'name'), given ->> 'identityKind', btrim(given ->> 'identityNumber'),
            given ->> 'interest', btrim(p_statement), clock_timestamp() > notice.closes_at, actor, p_client_key)
    RETURNING id INTO new_id;
    FOR f IN SELECT value FROM jsonb_array_elements(files) LOOP
        INSERT INTO procedure_objection_file (objection_id, storage_key, sha256, size_bytes, detected_type, original_name, uploaded_by)
        VALUES (new_id, f ->> 'storageKey', f ->> 'sha256', (f ->> 'size')::bigint, f ->> 'type', f ->> 'name', actor);
    END LOOP;
    RETURN QUERY SELECT new_id, false;
END;
$function$;

CREATE OR REPLACE FUNCTION transaction_deposit_professional(p_title uuid, p_kind text, p_depositor jsonb, p_documents jsonb, p_review_after interval, p_case text DEFAULT NULL::text)
 RETURNS TABLE(transaction_id uuid, conflict_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'snigf', 'public', 'pg_temp'
AS $function$
DECLARE
    actor      uuid := current_actor();
    title      land_title;
    profile    professional_profile;
    d_kind     text := btrim(p_depositor->>'kind');
    d_name     text := btrim(p_depositor->>'fullName');
    d_id_kind  text := btrim(p_depositor->>'identityKind');
    d_id_no    text := btrim(p_depositor->>'identityNumber');
    depositor  register_party;
    notary     uuid;
    party_name text;
    party_id_no text;
    holding    uuid;
    new_id     uuid;
    opened     uuid;
    doc        jsonb;
    v_case     uuid;
BEGIN
    SELECT * INTO title FROM land_title WHERE land_title.id = p_title FOR UPDATE;
    IF title.id IS NULL OR NOT holds_professional_at(actor, 'register.deposit.submit', title.office_id) THEN
        PERFORM register_refuse('TITLE_NOT_FOUND');
    END IF;
    IF title_state(p_title, title_current_version(p_title))->>'status' = 'CLOSED' THEN
        PERFORM register_refuse('TITLE_CLOSED');
    END IF;
    IF p_review_after IS NULL OR p_review_after <= interval '0' THEN
        PERFORM register_refuse('REVIEW_PERIOD_INVALID');
    END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('SALE', 'GIFT', 'INHERITANCE') THEN
        PERFORM register_refuse('DEPOSIT_INVALID');
    END IF;
    IF d_kind IS NULL OR d_kind NOT IN ('NATURAL_PERSON', 'LEGAL_PERSON')
       OR d_name IS NULL OR length(d_name) NOT BETWEEN 3 AND 200
       OR d_id_kind IS NULL OR d_id_kind !~ '^[A-Z_]{2,40}$'
       OR d_id_no IS NULL OR length(d_id_no) NOT BETWEEN 5 AND 64 OR d_id_no NOT LIKE '%DEMO%' THEN
        PERFORM register_refuse('DEPOSITOR_INVALID');
    END IF;
    IF p_documents IS NULL OR jsonb_typeof(p_documents) <> 'array' OR jsonb_array_length(p_documents) NOT BETWEEN 1 AND 20 THEN
        PERFORM register_refuse('DOCUMENTS_INVALID');
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_documents) x
                WHERE x->>'category' IS NULL OR x->>'category' NOT IN ('DEED', 'IDENTITY', 'AUTHORISATION', 'TAX_OR_DUTY', 'OTHER')) THEN
        PERFORM register_refuse('CATEGORY_INVALID');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_documents) x WHERE x->>'category' = 'DEED') THEN
        PERFORM register_refuse('DEED_REQUIRED');
    END IF;
    IF register_actor_interested(actor, p_title, NULL) THEN
        PERFORM register_refuse('ACTOR_HAS_INTEREST');
    END IF;
    IF EXISTS (SELECT 1 FROM pending_transaction t JOIN deposit_document d ON d.transaction_id = t.id
                WHERE t.title_id = p_title AND t.submitted_by_account = actor AND t.status IN ('HOLDING', 'IN_CONFLICT')
                  AND d.category = 'DEED'
                  AND d.sha256 IN (SELECT x->>'sha256' FROM jsonb_array_elements(p_documents) x WHERE x->>'category' = 'DEED')) THEN
        PERFORM register_refuse('DUPLICATE_DEPOSIT');
    END IF;
    v_case := deposit_case_resolve(title, p_case);
    IF v_case IS NOT NULL AND p_kind <> 'SALE' THEN
        PERFORM register_refuse('CASE_NOT_TRANSFER');
    END IF;
    -- A professional who is a person of the case never deposits for it.
    IF v_case IS NOT NULL AND register_case_handler(v_case, actor) THEN
        PERFORM register_refuse('ACTOR_HAS_INTEREST');
    END IF;

    SELECT * INTO depositor FROM register_party rp
     WHERE rp.office_id = title.office_id AND rp.kind = d_kind AND rp.full_name = d_name
       AND rp.identity_kind = d_id_kind AND rp.identity_number = d_id_no
     ORDER BY rp.created_at, rp.id LIMIT 1;
    IF depositor.id IS NULL THEN
        INSERT INTO register_party (office_id, kind, full_name, identity_kind, identity_number, created_by)
        VALUES (title.office_id, d_kind, d_name, d_id_kind, d_id_no, actor)
        RETURNING * INTO depositor;
    ELSIF depositor.account_id = actor THEN
        PERFORM register_refuse('ACTOR_HAS_INTEREST');
    END IF;

    SELECT * INTO profile FROM professional_profile WHERE user_id = actor;
    SELECT rp.id INTO notary FROM register_party rp
     WHERE rp.office_id = title.office_id AND rp.kind = 'NOTARY' AND rp.account_id = actor
     ORDER BY rp.created_at DESC, rp.id DESC LIMIT 1;
    IF notary IS NULL THEN
        SELECT CASE WHEN length(btrim(u.display_name)) >= 3 THEN left(btrim(u.display_name), 200) ELSE left('DEMO ' || btrim(u.display_name), 200) END
          INTO party_name FROM app_user u WHERE u.id = actor;
        party_id_no := CASE WHEN length(profile.registration_number) >= 5 THEN profile.registration_number ELSE 'PRO-' || profile.registration_number END;
        IF party_name IS NULL OR length(party_name) < 3 OR length(party_id_no) > 64 THEN
            PERFORM register_refuse('NOTARY_PARTY_INVALID');
        END IF;
        INSERT INTO register_party (office_id, kind, full_name, identity_kind, identity_number, chamber, registration_number, jurisdiction,
                                    account_id, created_by)
        VALUES (title.office_id, 'NOTARY', party_name, 'PROFESSIONAL_REGISTRATION', party_id_no, profile.chamber, profile.registration_number,
                profile.jurisdiction, actor, actor)
        RETURNING id INTO notary;
    END IF;

    SELECT t.id INTO holding FROM pending_transaction t WHERE t.title_id = p_title AND t.status = 'HOLDING';
    IF holding IS NULL THEN
        SELECT c.holding_id INTO holding FROM transaction_conflict c WHERE c.title_id = p_title AND c.status = 'OPEN' ORDER BY c.opened_at LIMIT 1;
    END IF;
    INSERT INTO pending_transaction (title_id, office_id, kind, channel, depositor_party_id, submitted_by_party_id, received_by,
                                     submitted_by_account, submitted_capacity, evidence_references, status, review_due_at, application_id)
    VALUES (p_title, title.office_id, p_kind, 'PROFESSIONAL_ACCOUNT', depositor.id, notary, NULL, actor, profile.profession,
            ARRAY(SELECT left((x->>'category') || ': ' || coalesce(x->>'name', ''), 200) FROM jsonb_array_elements(p_documents) x),
            CASE WHEN holding IS NULL THEN 'HOLDING' ELSE 'IN_CONFLICT' END, clock_timestamp() + p_review_after, v_case)
    RETURNING id INTO new_id;
    FOR doc IN SELECT x FROM jsonb_array_elements(p_documents) x LOOP
        INSERT INTO deposit_document (transaction_id, office_id, category, storage_key, sha256, size_bytes, detected_type, original_name, uploaded_by)
        VALUES (new_id, title.office_id, doc->>'category', doc->>'storageKey', doc->>'sha256', (doc->>'sizeBytes')::bigint, doc->>'mediaType',
                doc->>'name', actor);
    END LOOP;
    IF holding IS NOT NULL THEN
        INSERT INTO transaction_conflict (title_id, office_id, holding_id, arriving_id) VALUES (p_title, title.office_id, holding, new_id)
        RETURNING id INTO opened;
    END IF;
    RETURN QUERY SELECT new_id, opened;
END;
$function$;
