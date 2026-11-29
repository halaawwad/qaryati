# Entity Relationship Diagram

Generated from [`prisma/schema.prisma`](../prisma/schema.prisma): 16 tables, PostgreSQL 16.
GitHub renders the diagrams below. To export an image, paste a diagram into <https://mermaid.live>.

Notation: `||--o{` is one-to-many with a required parent, `|o--o{` is one-to-many with an optional parent (nullable foreign key).
`PK` primary key, `FK` foreign key, `UK` unique (alone or as part of a composite unique key).

## 1. Overview

How the content tables connect. `villages` is the centre of the model, and `sources` gives every fact its provenance.

```mermaid
erDiagram
    governorates ||--o{ local_authorities : "governorate_id"
    sources |o--o{ local_authorities : "source_id"
    governorates ||--o{ villages : "governorate_id"
    local_authorities |o--o{ villages : "local_authority_id"
    sources |o--o{ villages : "name_origin_source_id"
    villages ||--o{ village_names : "village_id"
    sources |o--o{ village_names : "source_id"
    villages ||--o{ nearby_places : "village_id"
    villages |o--o{ nearby_places : "related_village_id"
    villages ||--o{ population_records : "village_id"
    sources ||--o{ population_records : "source_id"
    villages ||--o{ historical_events : "village_id"
    sources |o--o{ historical_events : "source_id"
    villages ||--o{ landmarks : "village_id"
    sources |o--o{ landmarks : "source_id"
    villages ||--o{ heritage_items : "village_id"
    sources |o--o{ heritage_items : "source_id"
    villages ||--o{ economic_activities : "village_id"
    sources |o--o{ economic_activities : "source_id"
    villages ||--o{ facilities : "village_id"
    sources |o--o{ facilities : "source_id"
```

## 2. Content tables

All columns of the geography and village content tables.

```mermaid
erDiagram
    governorates ||--o{ local_authorities : "governorate_id"
    sources |o--o{ local_authorities : "source_id"
    governorates ||--o{ villages : "governorate_id"
    local_authorities |o--o{ villages : "local_authority_id"
    sources |o--o{ villages : "name_origin_source_id"
    villages ||--o{ village_names : "village_id"
    sources |o--o{ village_names : "source_id"
    villages ||--o{ nearby_places : "village_id"
    villages |o--o{ nearby_places : "related_village_id"
    villages ||--o{ population_records : "village_id"
    sources ||--o{ population_records : "source_id"
    villages ||--o{ historical_events : "village_id"
    sources |o--o{ historical_events : "source_id"
    villages ||--o{ landmarks : "village_id"
    sources |o--o{ landmarks : "source_id"
    villages ||--o{ heritage_items : "village_id"
    sources |o--o{ heritage_items : "source_id"
    villages ||--o{ economic_activities : "village_id"
    sources |o--o{ economic_activities : "source_id"
    villages ||--o{ facilities : "village_id"
    sources |o--o{ facilities : "source_id"
    governorates {
        uuid id PK
        text name_ar UK
        text name_en UK
        text code UK
        timestamp created_at
        timestamp updated_at
    }
    local_authorities {
        uuid id PK
        uuid governorate_id FK, UK
        text name_ar UK
        text name_en "nullable"
        LocalAuthorityType type
        uuid source_id FK "nullable"
        int as_of_year "nullable"
        timestamp created_at
        timestamp updated_at
    }
    villages {
        uuid id PK
        text slug UK
        text pcbs_code UK "nullable"
        text name_ar
        text name_en "nullable"
        uuid governorate_id FK
        uuid local_authority_id FK "nullable"
        text name_origin "nullable"
        uuid name_origin_source_id FK "nullable"
        decimal latitude "nullable"
        decimal longitude "nullable"
        int elevation_m "nullable"
        decimal area_dunums "nullable"
        text location_description "nullable"
        text historical_overview "nullable"
        text geo_display_name "nullable"
        timestamp geo_enriched_at "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    village_names {
        uuid id PK
        uuid village_id FK
        text name
        text language
        VillageNameType name_type
        int period_from "nullable"
        int period_to "nullable"
        uuid source_id FK "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    nearby_places {
        uuid id PK
        uuid village_id FK, UK
        uuid related_village_id FK "nullable"
        text place_name UK
        PlaceType place_type
        PlaceRelation relation
        decimal distance_km "nullable"
        timestamp created_at
        timestamp updated_at
    }
    sources {
        uuid id PK
        text title
        text author "nullable"
        text publisher "nullable"
        int year "nullable"
        text url "nullable"
        SourceType source_type
        text citation_text "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    population_records {
        uuid id PK
        uuid village_id FK, UK
        int population
        int reference_year UK
        timestamp reference_date "nullable"
        uuid source_id FK, UK
        boolean is_estimate
        boolean is_preferred
        boolean needs_review
        text notes "nullable"
        uuid verified_by_id FK "nullable"
        timestamp verified_at "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    historical_events {
        uuid id PK
        uuid village_id FK
        text title
        text description "nullable"
        int event_year "nullable"
        timestamp event_date "nullable"
        boolean is_approximate
        text category "nullable"
        uuid source_id FK "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    landmarks {
        uuid id PK
        uuid village_id FK
        text name_ar
        text name_en "nullable"
        LandmarkType landmark_type
        text description "nullable"
        decimal latitude "nullable"
        decimal longitude "nullable"
        uuid source_id FK "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    heritage_items {
        uuid id PK
        uuid village_id FK
        HeritageCategory category
        text name
        text description "nullable"
        uuid source_id FK "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    economic_activities {
        uuid id PK
        uuid village_id FK
        EconomicCategory category
        text name
        text description "nullable"
        boolean is_major
        uuid source_id FK "nullable"
        int as_of_year "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    facilities {
        uuid id PK
        uuid village_id FK
        FacilityType facility_type
        text name
        text description "nullable"
        decimal latitude "nullable"
        decimal longitude "nullable"
        uuid source_id FK "nullable"
        int as_of_year "nullable"
        VerificationStatus verification_status
        int version
        uuid created_by_id FK "nullable"
        uuid updated_by_id FK "nullable"
        timestamp deleted_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
```

Shared columns on content tables:

| Column | Purpose |
|---|---|
| `verification_status` | `PENDING`, `VERIFIED` or `REJECTED`; new content starts as `PENDING` |
| `version` | Starts at 1. The column alone does not prevent lost updates: optimistic locking works only where an endpoint compares the client's version and returns `409 Conflict` when it is stale. Sources update / delete and Population update / review / preferred selection use `expectedVersion`; Source review on the current branch also uses it. Actual changes increment the version, while matching no-ops do not. Population soft delete does not check or increment it. Village update / verify / reject, alternate-name update, and geo enrichment with `expectedVersion` also check it; Village and alternate-name soft deletes do not check or increment it |
| `deleted_at` | Soft delete; rows are hidden, not removed. Tables without this column (for example `nearby_places`, the reference tables, `users` and `refresh_tokens`) are not soft-deleted |
| `created_by_id`, `updated_by_id` | References to `users` (lines omitted above to keep the diagram readable) |
| `source_id` | Reference to `sources` for provenance |

`sources` has nullable creator and updater references to `users`, including `updated_by_id` for a review on the current branch. It has no separate verifier or verification-time columns; the review actor is also captured in the audit record. Source verification and rejection are implemented on this branch, pending team confirmation of the transition policy and merge to `main`.

`population_records` requires a Village and Source and has nullable `verified_by_id` and `verified_at` verification metadata. Its unique key is (`village_id`, `reference_year`, `source_id`): several sources can report the same year, but a soft-deleted row still reserves its key. The partial unique index allows at most one record with `is_preferred = true` per village and year, including a soft-deleted row if one retains that flag. Population soft deletion and rejection clear preference. Reviewers and administrators can select a preferred record; reads default to preferred records, while `includeAll=true` includes both preference values. `needs_review` records the application's anomaly flag and is cleared by verification. These are implemented workflows, not additional database constraints.

Soft-deleting a Source hides it from Source reads but leaves its foreign key and historical Population records intact. Source status changes likewise do not cascade to those records.

## 3. Users, authentication, audit and change requests

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "user_id"
    users |o--o{ audit_logs : "actor_id"
    users ||--o{ change_requests : "requested_by_id"
    users |o--o{ change_requests : "reviewed_by_id"
    users |o--o{ population_records : "verified_by_id"
    users |o--o{ sources : "created_by_id"
    users |o--o{ sources : "updated_by_id"
    users {
        uuid id PK
        text email UK
        text password_hash
        text full_name
        Role role
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamp expires_at
        timestamp revoked_at "nullable"
        timestamp created_at
        timestamp updated_at
    }
    audit_logs {
        uuid id PK
        text entity_type
        text entity_id
        AuditAction action
        uuid actor_id FK "nullable"
        jsonb before "nullable"
        jsonb after "nullable"
        text request_id "nullable"
        timestamp created_at
    }
    change_requests {
        uuid id PK
        text entity_type
        text entity_id
        int base_version
        jsonb proposed_changes
        text reason "nullable"
        ChangeRequestStatus status
        uuid requested_by_id FK
        uuid reviewed_by_id FK "nullable"
        text review_comment "nullable"
        timestamp created_at
        timestamp updated_at
        timestamp reviewed_at "nullable"
    }
```

- `refresh_tokens` stores only a SHA-256 hash of each token; rotation revokes the old row.
- `audit_logs` has no `updated_at`, and the application only inserts into it: there is no application code path that updates or deletes audit rows. The database does not enforce this (no trigger or revoked permission). Its optional `actor_id` is a User foreign key; `entity_type` + `entity_id` identify an application entity and are not foreign keys. Business mutations and their audit records share a transaction.
- `change_requests` uses the same polymorphic `entity_type` + `entity_id`, with no foreign key to the target, plus `base_version` to detect edits made in the meantime. The requester is a required User foreign key and the reviewer is optional. The implemented API currently accepts Population proposals and supports submission, listing, detail, approval, rejection and owner withdrawal. Withdrawal uses `REJECTED` and an audit marker. Approval updates Population, the request and both audit records atomically.

## Constraints and indexes

Besides primary and foreign keys, the database enforces these rules. The last four groups are written by hand in the `init` migration, because Prisma cannot express them in `schema.prisma`.

| Table | Rule | Kind |
|---|---|---|
| `users` | `email` unique | Unique index |
| `refresh_tokens` | `token_hash` unique | Unique index |
| `governorates` | `name_ar`, `name_en` and `code` each unique | Unique indexes |
| `local_authorities` | (`governorate_id`, `name_ar`) unique | Composite unique index |
| `villages` | `slug` unique; `pcbs_code` unique when set | Unique indexes |
| `nearby_places` | (`village_id`, `place_name`) unique | Composite unique index |
| `population_records` | (`village_id`, `reference_year`, `source_id`) unique | Composite unique index |
| `population_records` | **At most one preferred record per village and year**: unique (`village_id`, `reference_year`) `WHERE is_preferred = true` | Partial unique index (`population_records_one_preferred_per_year_idx`) |
| `nearby_places` | A village pair is stored once, in either direction: unique (`LEAST(village_id, related_village_id)`, `GREATEST(...)`) `WHERE related_village_id IS NOT NULL` | Expression unique index (`nearby_places_unique_village_pair_idx`) |
| `nearby_places` | A village cannot be near itself: `related_village_id IS NULL OR village_id <> related_village_id` | Check constraint |
| `population_records` | `population > 0`; `reference_year BETWEEN 1800 AND 2100` | Check constraints |
| `villages`, `landmarks`, `facilities` | `latitude` between -90 and 90, `longitude` between -180 and 180 (or null) | Check constraints |

Foreign-key indexes include `sources.created_by_id` and `updated_by_id`; Population indexes its village, Source, verifier, creator and updater; Change Requests index requester and reviewer as well as status. `audit_logs` is indexed on (`entity_type`, `entity_id`), `actor_id` and `created_at`. Other content indexes include `villages.governorate_id` and `landmarks.source_id`.

In the diagrams, `UK` marks a column that is unique on its own or part of a composite unique key; the table above says which.

## Referential rules

- Every foreign key uses `ON DELETE RESTRICT`: a parent cannot be hard-deleted while rows reference it.
- Most content is removed by soft delete (`deleted_at`). The exception is `nearby_places`, which has no `deleted_at`: `DELETE /villages/:id/nearby/:relationId` (ADMIN only) removes the row, and the audit log keeps a copy of it in `before`.
- Reference tables (`governorates`, `local_authorities`) have no `deleted_at`; see [ADR 0001](adr/0001-reference-tables-read-only.md).
