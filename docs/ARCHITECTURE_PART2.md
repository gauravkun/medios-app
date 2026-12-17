# MediOS — Part 2 Architecture & Database Foundation

Status: **foundation only** (Section 8 scope honoured — no clinical reasoning executed).
Built as a **modular monolith** inside the existing FastAPI + MongoDB backend. Reuses
existing `patients`, `users`, `encounters`, `documents`, `attachments`. All additions
are additive & non-destructive.

## 1. Updated project architecture
```
backend/
  server.py            # existing API (unchanged behaviour) + startup runs clinical migration
  cardio_data.py       # existing
  seed_data.py         # existing
  clinical/            # NEW package (modular monolith)
    __init__.py
    schema.py          # collection names, enums, index specs
    models.py          # Pydantic models for all clinical entities
    engines.py         # 14 engines + orchestrator (INTERFACE ONLY)
    migrations.py      # additive/idempotent apply, status, safe rollback
```
Frontend: unchanged in Part 2.

## 2. Entity-Relationship (logical; MongoDB string references, not SQL FKs)
```
users(1) ──< patients(1) ──< clinical_encounters(1) ──< encounter_vitals
                                   │                   ├─< encounter_observations
                                   │                   ├─< encounter_findings
                                   │                   ├─< checklist_responses >── checklist_items
                                   │                   └─< ai_assessments(immutable, versioned)
                                   │                            ├─< differentials
                                   │                            ├─< missing_information
                                   │                            └─< recommendations ──< recommendation_evidence
ai_assessments ──< assessment_versions (version history pointers)

Knowledge (specialty-independent, DB-maintained):
specialties ──< clinical_presentations
diseases ──< disease_manifestations >── manifestations(symptoms/signs)
clinical_rules / differential_rules / red_flags / investigations / management_pathways / contraindications
   └─ all optionally reference evidence_sources

Evidence/RAG:
evidence_sources(1) ──< knowledge_documents(1) ──< knowledge_chunks
knowledge_documents ──< knowledge_reviews

Audit: audit_events (actor_id, action, entity_type, entity_id, patient_id, timestamp)
```
Reused `patients`/`users` are the single source of patient/user identity — no duplicates.

## 3. Module responsibility map (14 engines + orchestrator)
See `clinical/engines.py` docstrings. Each engine is a stateless service with one
responsibility; methods raise `NotImplementedError("Part 3+")` so no fabricated
clinical output is possible yet.

## 4. Module dependency map
```
ClinicalIntelligenceOrchestrator
  ├─ PatientContextManager      -> patients, clinical_encounters
  ├─ ClinicalDataParser         -> encounter_observations/findings/vitals
  ├─ HistoryAndChecklistEngine  -> checklist_* (+ ClinicalDataParser)
  ├─ ClinicalKnowledgeEngine    -> diseases/manifestations/rules/presentations
  ├─ EmergencyScreeningEngine   -> red_flags (+ ClinicalKnowledgeEngine)
  ├─ PatternRecognitionEngine   -> ClinicalKnowledgeEngine
  ├─ DifferentialDiagnosisEngine-> ClinicalKnowledgeEngine + PatternRecognition
  ├─ MissingInformationEngine   -> checklist_* + ClinicalDataParser
  ├─ NextBestStepEngine         -> Differential + MissingInformation
  ├─ InvestigationRecommendationEngine -> ClinicalKnowledge + EvidenceValidation
  ├─ ManagementSupportEngine    -> management_pathways + EvidenceValidation
  ├─ EvidenceValidationEngine   -> evidence_sources/knowledge_*
  ├─ ReassessmentEngine         -> ai_assessments (new version, never overwrite)
  └─ ClinicalOutputFormatter    -> AiAssessment -> clinician-facing output
```

## 5. Data flow (encounter → assessment)
patient selected → `clinical_encounters` created → observations/vitals/findings captured
(each with value+unit+timestamp+source) + checklist responses (state separate from
completion) → Orchestrator runs engines (Part 3) → an **immutable** `ai_assessments`
document (version N) with differentials/missing-info/recommendations (each recommendation
carries evidence or `evidence_available=false`) → clinician reviews → recommendation
status transitions suggested→reviewed→accepted/declined→completed/deferred → reassessment
creates version N+1 (old version retained).

## 6. Security & access-control model
- Auth: Google sign-in (`POST /api/auth/google`); server-side `user_sessions` (Bearer, 7-day TTL).
- **Enforced access layer — `clinical/access.py` `ClinicalRepo(db, user, is_admin)`**: the
  ONLY sanctioned path to clinical collections (engines/endpoints get a repo, never raw `db`).
  - Tenant collections (`schema.TENANT_COLLECTIONS`, 11): `owner_id` always taken from the
    authenticated user (client value ignored, cannot be changed by update); every
    read/update/delete filtered by `owner_id`; `require_encounter()` returns "not found" for
    missing *and* foreign encounters (no existence leak).
  - Knowledge collections (`schema.KNOWLEDGE_COLLECTIONS`, 21): read by any signed-in doctor,
    write admin-only.
  - Immutable (`ai_assessments`, `assessment_versions`, `audit_events`): insert-only.
  - Non-clinical collections (patients, users…) are not reachable through the repo.
  - Every write emits an `audit_events` row (actor, action, entity — no clinical content).
  - `organization_id` reserved; org-level tenancy will be added to `_scope()` when orgs exist.
- **Referential integrity — `clinical/integrity.py`**: MongoDB has no FKs, so
  `schema.REFERENCES` declares every relationship; `validate_references()` runs on every repo
  insert/update (required refs, target must exist, patient-data targets must share the
  owner). `scan_orphans(db)` audits dangling references (live DB: 0 orphans).
- **PHI enforcement — `clinical/phi_guard.py`**: every knowledge write/update is blocked if it
  carries patient keys (`patient_id`, `owner_id`, `dob`, `mrn`…) or text matching e-mail,
  phone, SSN, Aadhaar, NHS no., MRN/UHID, DOB, full dates, "Patient name:", or the name of any
  patient stored in MediOS. `embedding_gate()` MUST be called before any embedding is
  generated: re-scans the chunk and requires the parent document `review_status=approved`.
- Admin: `is_admin()` (email whitelist + role); admin endpoints gated.
- Tests: `backend/tests/test_clinical_guards.py` (15 tests, isolated throwaway DBs).

## 7. Migration & rollback strategy
- `clinical/migrations.py` `apply()` — additive, idempotent (safe to rerun), run on
  startup; records in `clinical_migrations` (id `0001_clinical_foundation`).
- `rollback()` — drops ONLY the 33 clinical DATA collections and ONLY when all are empty
  (refuses otherwise); never touches existing app collections. Verified in dev.
- **Count: 34 = 33 data collections + 1 bookkeeping (`clinical_migrations`).** Rollback
  keeps `clinical_migrations` (it stores the rollback record), so a fresh re-apply creates
  33. No collection is missing; none of the 5 reused collections is recreated.
- `apply()` retries transient create failures and reports `errors`/`missing`; status is
  `incomplete` (not silently `applied`) if anything is absent.
- Backup/recovery: platform-managed MongoDB; rollback is the app-level safety net.

## 8. Future specialty expansion
Knowledge is DB-maintained and specialty-tagged (`specialties`, `clinical_presentations`,
`diseases.specialties[]`, `red_flags.specialty`, versioned `checklist_templates`). Adding
Cardiology / Respiratory / Neurology / OBG = inserting specialty + presentation +
disease/manifestation/rule/checklist rows and evidence — **no core engine rewrite**.
First domain: **General Medicine** (chest pain, fever, breathlessness) in Part 3.
```
```
