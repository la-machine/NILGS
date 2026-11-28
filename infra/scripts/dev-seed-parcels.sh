#!/usr/bin/env bash
# SNIGF/NILGS - Copyright (c) 2026 FLYT.
# Author: Pythagore.
# Synthetic parcels for development (docs/guides/demo-accounts.md): eight DEMO parcels at the
# Douala office (DLA1), about 40 m square, in eight districts of Douala, recorded as
# cadastre.dla@demo.invalid. They show on the parcel list and the map views of DLA1's staff.
#
#   bash infra/scripts/dev-seed-demo.sh       (first: the offices and cadastre.dla)
#   bash infra/scripts/dev-seed-parcels.sh    (the stack must be running)
#
# Each parcel gets a real reference from the office's counter (DEMO-PCL-DLA1-<year>-<n>-<check>)
# and is audited as PARCEL_CREATED by the service "dev-seed-parcels"; overlap detection runs as
# for any parcel. Running it again adds only the missing ones (each is marked DEMO-SEED-DLA-nn).
# Refused unless SNIGF_PROFILE=dev; never a migration, so this data can never exist outside
# development. Everything is synthetic.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
[[ "$(sed -n 's/^SNIGF_PROFILE=//p' .env | tr -d '\r')" == "dev" ]] || { echo "refusing: SNIGF_PROFILE is not dev" >&2; exit 1; }
docker compose ps --status running --services | grep -qx db \
  || { echo "the stack is not running: docker compose up -d --wait" >&2; exit 1; }

# Git Bash must not rewrite arguments for docker.
MSYS2_ARG_CONV_EXCL="*" docker compose exec -T -u postgres db psql -X -q -v ON_ERROR_STOP=1 -d snigf <<'SQL'
SET search_path = snigf, public;

-- ISO/IEC 7064 MOD 37,36 over 0-9 A-Z, hyphens ignored, as org.snigf.mvp.shared.id.CheckCharacter.
CREATE FUNCTION pg_temp.check_character(p_body text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE
    alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    m int := 36;
    p int := 36;
    s int;
    c text;
BEGIN
    FOREACH c IN ARRAY regexp_split_to_array(replace(p_body, '-', ''), '') LOOP
        s := (p + strpos(alphabet, c) - 1) % m;
        IF s = 0 THEN
            s := m;
        END IF;
        p := (2 * s) % (m + 1);
    END LOOP;
    RETURN substr(alphabet, ((m + 1 - p) % m) + 1, 1);
END;
$f$;

DO $seed$
DECLARE
    office_id uuid := (SELECT id FROM office WHERE code = 'DLA1');
    actor     uuid := (SELECT id FROM app_user WHERE lower(email) = 'cadastre.dla@demo.invalid');
    yr        int := extract(year FROM now())::int;
    p         record;
    gj        text;
    checked   geometry_check_result;
    body      text;
    reference text;
    parcel_id uuid;
    added     int := 0;
BEGIN
    IF office_id IS NULL OR actor IS NULL THEN
        RAISE EXCEPTION 'run infra/scripts/dev-seed-demo.sh first: DLA1 and cadastre.dla@demo.invalid are needed';
    END IF;
    PERFORM set_config('snigf.actor_id', actor::text, true);

    -- Mark, district, south-west corner (longitude, latitude); each side 0.00036 degree, about 40 m.
    FOR p IN SELECT * FROM (VALUES
        ('DEMO-SEED-DLA-01', 'Akwa, Douala',      9.7005, 4.0505),
        ('DEMO-SEED-DLA-02', 'Bonanjo, Douala',   9.6905, 4.0425),
        ('DEMO-SEED-DLA-03', 'Bonapriso, Douala', 9.6985, 4.0305),
        ('DEMO-SEED-DLA-04', 'Deido, Douala',     9.7125, 4.0655),
        ('DEMO-SEED-DLA-05', 'Bali, Douala',      9.7055, 4.0405),
        ('DEMO-SEED-DLA-06', 'New Bell, Douala',  9.7155, 4.0395),
        ('DEMO-SEED-DLA-07', 'Makepe, Douala',    9.7505, 4.0655),
        ('DEMO-SEED-DLA-08', 'Bonaberi, Douala',  9.6655, 4.0755)
    ) AS t(mark, locality, lon, lat) LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM parcel_version v WHERE v.external_reference = p.mark);
        gj := format('{"type":"Polygon","coordinates":[[[%s,%s],[%s,%s],[%s,%s],[%s,%s],[%s,%s]]]}',
                     p.lon, p.lat, p.lon + 0.00036, p.lat, p.lon + 0.00036, p.lat + 0.00036, p.lon, p.lat + 0.00036, p.lon, p.lat);
        checked := normalize_parcel_geometry(gj, 4326);
        IF NOT checked.ok THEN
            RAISE EXCEPTION 'geometry of % refused: % %', p.mark, checked.error_code, checked.error_detail;
        END IF;
        body := format('DEMO-PCL-DLA1-%s-%s', yr, lpad(next_reference_number('PCL', 'DLA1', yr)::text, 6, '0'));
        reference := body || '-' || pg_temp.check_character(body);
        parcel_id := uuidv7();
        INSERT INTO parcel (id, reference, office_id, current_version_no, created_by)
        VALUES (parcel_id, reference, office_id, 1, actor);
        INSERT INTO parcel_version (id, parcel_id, version_no, geom, area_m2, source_srid, source_geojson_sha256, locality,
                                    external_reference, created_by)
        VALUES (uuidv7(), parcel_id, 1, checked.geom, checked.area_m2, 4326, encode(sha256(convert_to(gj, 'UTF8')), 'hex'),
                p.locality, p.mark, actor);
        INSERT INTO audit_event (id, actor_type, actor_label, action, entity_type, entity_id, entity_ref, outcome, reason,
                                 correlation_id, details)
        VALUES (gen_random_uuid(), 'SERVICE', 'dev-seed-parcels', 'PARCEL_CREATED', 'PARCEL', parcel_id, reference, 'SUCCESS',
                'development seed (dev-seed-parcels.sh)', gen_random_uuid(),
                jsonb_build_object('office', 'DLA1', 'locality', p.locality, 'areaM2', checked.area_m2, 'sourceSrid', 4326));
        RAISE NOTICE '%  %  % m2', reference, p.locality, checked.area_m2;
        added := added + 1;
    END LOOP;
    RAISE NOTICE '% parcel(s) added at DLA1', added;
END;
$seed$;
SQL

# A neighbourhood: 140 adjacent lots of a block of Douala III, around its real buildings and between its real streets
# (infra/seed/douala-iii-block.geojson, derived from OpenStreetMap, ODbL). Not property boundaries: DEMO lots, so that
# the map views show neighbours, streets and the ground under them. Marked DEMO-SEED-DLA3-nnn.
# The file goes through standard input, dollar-quoted (it is too large for an argument).
{
printf 'SET search_path = snigf, public;
CREATE TEMP TABLE block_source AS SELECT $geojson$'
cat infra/seed/douala-iii-block.geojson
printf '$geojson$::jsonb AS j;
'
cat <<'SQL'

CREATE FUNCTION pg_temp.check_character(p_body text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE
    alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    p int := 36;
    s int;
    c text;
BEGIN
    FOREACH c IN ARRAY regexp_split_to_array(replace(p_body, '-', ''), '') LOOP
        s := (p + strpos(alphabet, c) - 1) % 36;
        IF s = 0 THEN
            s := 36;
        END IF;
        p := (2 * s) % 37;
    END LOOP;
    RETURN substr(alphabet, ((37 - p) % 36) + 1, 1);
END;
$f$;

CREATE TEMP TABLE block_lot AS
SELECT row_number() OVER () AS n, f -> 'geometry' AS geometry
  FROM block_source, jsonb_array_elements(block_source.j -> 'features') AS f;

DO $seed$
DECLARE
    office_id uuid := (SELECT id FROM office WHERE code = 'DLA1');
    actor     uuid := (SELECT id FROM app_user WHERE lower(email) = 'cadastre.dla@demo.invalid');
    yr        int := extract(year FROM now())::int;
    lot       record;
    mark      text;
    gj        text;
    checked   geometry_check_result;
    body      text;
    reference text;
    parcel_id uuid;
    added     int := 0;
BEGIN
    PERFORM set_config('snigf.actor_id', actor::text, true);
    FOR lot IN SELECT * FROM block_lot ORDER BY n LOOP
        mark := 'DEMO-SEED-DLA3-' || lpad(lot.n::text, 3, '0');
        CONTINUE WHEN EXISTS (SELECT 1 FROM parcel_version v WHERE v.external_reference = mark);
        gj := lot.geometry::text;
        checked := normalize_parcel_geometry(gj, 32632);
        IF NOT checked.ok THEN
            RAISE EXCEPTION 'geometry of % refused: % %', mark, checked.error_code, checked.error_detail;
        END IF;
        body := format('DEMO-PCL-DLA1-%s-%s', yr, lpad(next_reference_number('PCL', 'DLA1', yr)::text, 6, '0'));
        reference := body || '-' || pg_temp.check_character(body);
        parcel_id := uuidv7();
        INSERT INTO parcel (id, reference, office_id, current_version_no, created_by)
        VALUES (parcel_id, reference, office_id, 1, actor);
        INSERT INTO parcel_version (id, parcel_id, version_no, geom, area_m2, source_srid, source_geojson_sha256, locality,
                                    external_reference, created_by)
        VALUES (uuidv7(), parcel_id, 1, checked.geom, checked.area_m2, 32632, encode(sha256(convert_to(gj, 'UTF8')), 'hex'),
                'Douala III (DEMO block, OpenStreetMap)', mark, actor);
        INSERT INTO audit_event (id, actor_type, actor_label, action, entity_type, entity_id, entity_ref, outcome, reason,
                                 correlation_id, details)
        VALUES (gen_random_uuid(), 'SERVICE', 'dev-seed-parcels', 'PARCEL_CREATED', 'PARCEL', parcel_id, reference, 'SUCCESS',
                'development seed (dev-seed-parcels.sh, Douala III block)', gen_random_uuid(),
                jsonb_build_object('office', 'DLA1', 'locality', 'Douala III', 'areaM2', checked.area_m2, 'sourceSrid', 32632));
        added := added + 1;
    END LOOP;
    RAISE NOTICE '% lot(s) of the Douala III block added at DLA1', added;
END;
$seed$;
SQL
} | MSYS2_ARG_CONV_EXCL="*" docker compose exec -T -u postgres db psql -X -q -v ON_ERROR_STOP=1 -d snigf
echo "Done. Sign in as cadastre.dla@demo.invalid and open Parcels (docs/guides/demo-accounts.md)."
