# MediOS — Product Requirements & Build Log

## Original Problem Statement
Build **MediOS**, an AI-assisted clinical documentation operating system for doctors. A structured
clinical documentation & workflow platform (NOT a chatbot) where doctors rapidly create patient
histories, examinations, investigations, treatment records, progress notes and discharge summaries
through selectable clinical components. Flow: doctor selects structured findings → app asks
intelligent follow-up questions → doctor edits/confirms → structured DB record → AI converts to
professional documentation → doctor reviews → export/share/print. Minimize typing.

## Stack
> Repos: this one (`medios-app`) is the Expo frontend; the API is the separate `medios-api` repo.
- **Frontend:** Expo (React Native) + expo-router, @tanstack/react-query, @gorhom/bottom-sheet,
  Feather icons, react-native-reanimated/gesture-handler.
- **Backend:** FastAPI + MongoDB (motor), in `medios-api`.
- **AI:** Anthropic Claude (Haiku by default, set by `LLM_MODEL`/`OCR_MODEL`) via the `anthropic` SDK for HOPI/history/
  discharge generation and prescription OCR (vision). *(Originally Claude Sonnet 4.6.)*
- **Auth:** Google sign-in (ID token -> `POST /api/auth/google` -> session token; web uses Google Identity Services, native later).
- **Storage:** GridFS in MongoDB for prescription/attachment uploads.
- **PDF:** reportlab server-side.

## User Personas
- **Doctor** (primary): documents encounters fast, reviews AI drafts, exports PDFs.
- **Admin / Clinic** (future): manages complaint library, templates, multiple doctors.

## Core Requirements (static)
- Structured chief-complaint library (searchable, categorized, custom).
- Per-complaint structured question schemas (SOCRATES pain, fever, cough, breathlessness,
  vomiting, diarrhea, generic) driven by DB config, not hardcoded UI.
- AI documentation that NEVER fabricates: blank field = "not documented".
- Clinician control: every AI output is a reviewable, editable draft.
- Tenant-scoped data (owner_id on every record), audit logging, usage metering, plans.

## Implemented (2026-09-07)
- Google login + onboarding (name, specialty, reg no, clinic, doc style).
- 5-tab nav: Home, Patients, New Encounter (emphasized center), Documents, Profile.
- Home dashboard: greeting, today stats, quick actions, pending drafts, recent patients.
- Patients: list + search, create, patient profile (Overview/Encounters/Meds/Documents tabs).
- New Encounter flow: patient select + type + department → encounter.
- Core encounter screen: chief complaint picker (bottom sheet, recent + categories + custom),
  dynamic questionnaire bottom sheet (chips, 0-10 slider, duration, yes/no), complaint cards with
  summary/edit/delete/reorder, vitals, autosave ("Saving…/Saved").
- Past medication upload (Take Photo / Image / PDF) → object storage (GridFS) → AI OCR extract →
  editable confirm sheet → saved to patient meds.
- Document generation: Chief Complaints (deterministic), HOPI / Full History / Discharge (Claude),
  with provenance + "AI-generated draft — clinician review required" banner.
- Document editor: editable rich text, autosave, Copy, Export PDF (branded reportlab PDF).
- Documents library with type filters. Profile with plan + AI usage meter.
- Backend: 170-complaint seeded library, 23 departments, 11 encounter types, audit logs,
  usage metering, FREE-plan AI limit (5/mo) with entitlement gating, demo doctor + 3 sample patients.

## Test Status
- Backend: 28/28 pytest PASS (auth, patients, encounters, complaints, AI HOPI non-fabrication
  verified, documents, PDF, OCR, medications, usage, tenant isolation).
- Frontend E2E verified: login, dashboard, patients, new-encounter, encounter (picker + SOCRATES
  questionnaire + cards + vitals + gen), document editor (AI banner + autosave), documents, profile.

## Product-quality upgrade — Cardiovascular engine + ECG intelligence (2026-09-08, iteration 3)
Directive: make MediOS function like a real clinical operating system, not an AI demo. Delivered:
- **Adaptive cardiovascular history engine** (`medios-api/app/data/cardio_data.py`): 5 presentations
  (chest pain, dyspnea, palpitations, syncope, heart failure) as database-driven schemas served
  ON DEMAND (never bundled client-side). Progressive disclosure via field-level conditionals
  ({field, in:[...]}), question priority (CORE/HIGH_RISK etc), yes_no_unknown (blank ≠ no),
  shared modules (functional capacity, risk factors, cardiac history, meds/exposures, family history),
  and server-computed red-flag detection surfaced as a banner.
- **ECG as a first-class object** (`ecg_studies`): upload → `/api/ecg/analyze` runs a STRICT-JSON
  systematic 14-point read (Claude vision) that NEVER fabricates measurements (null + limitations
  when unreadable), hedged language, confidence, urgent_flags. Clinician review
  (`/api/ecg/{id}/review`) accept/edit/reject with the AI interpretation preserved byte-for-byte.
  ECG review screen shows image, structured findings, rapid read, "why", differentials, limitations.
- **Cardiovascular history document** (`cardiovascular_history`): UPPERCASE section headings,
  only-documented negatives, incorporates the clinician-approved ECG interpretation.
- Clinician-workstation UX: full-screen `/cardio/[id]` (fast, no theatre), AI clearly labelled
  "AI-GENERATED DRAFT — CLINICIAN REVIEW REQUIRED". Tested 54/54 backend + 12/12 frontend.

## Gap-fill grounded in Cardio.pdf (2026-09-08, iteration 4)
Used the uploaded Cardio.pdf (Harrison's 21e cardiovascular material) as the clinical source to close
two architecture gaps the spec emphasises (no rebuild — additive):
- **Serial ECG comparison** (`POST /api/ecg/{id}/compare`): compares the current ECG against the
  patient's most recent prior ECG using both structured interpretations, returns a structured diff
  (NEW / PERSISTENT / RESOLVED / IMPROVED / WORSENED / UNCHANGED / UNCERTAIN) + summary. Verified it
  reports only technically-supported changes and never fabricates clinical change. Surfaced on the
  ECG review screen ("Serial comparison" card).
- **ECG-triggered history** (source-derived rules in `cardio_data.suggested_history_from_ecg`): ECG
  findings map to the specific additional history Cardio.pdf calls for — AF → stroke/bleeding risk &
  anticoagulation; pre-excitation/WPW → syncope, palpitations, family sudden death; prolonged QT →
  syncope, family history, QT drugs, electrolytes; VT → structural disease, LV function, ICD/shocks;
  prior-MI/Q-waves → CAD risk factors & chest pain; Brugada → syncope, nocturnal events, fever.
  Returned on `/api/ecg/analyze` as `suggested_history` and shown as a "Suggested history to document" card.

## Backlog / Remaining Production Requirements
- **P1 (done 2026-09-08):** History module (past/surgical/drug/allergy/family/personal), Examination
  module (general + CVS/Resp/Abdomen/CNS) with AI examination note, Specialty workflows
  (pediatrics birth/immunization/milestones/growth, obstetrics G/P/A/L/LMP/EDD) conditional on
  department/type, Prescription builder (confirmed meds → branded Rx PDF with medication table) +
  manual medication entry.
- **P1 remaining:** investigations entry; document crop/rotate for attachments; logo upload for PDF branding.
- **P2:** Specialty adaptation (peds birth/immunization/growth, obstetric G/P/A/L/LMP/EDD),
  offline-first sync, admin clinical-library editor, real multi-tenancy (organizations),
  Stripe/Razorpay billing, analytics.
- **P3:** Lab/hospital integrations, voice documentation → structured fields, advanced AI.

## Next Tasks
1. Build the History & Examination structured modules into the encounter flow.
2. Add investigations module + attach lab reports.
3. Specialty workflows (pediatric & obstetric) with dedicated capture.

## ECG Rework (June 2026)
Root cause of "wrong ECG outputs": a general vision LLM cannot reliably read ECG waveforms from
photos (unstable read-to-read; was fabricating identical numbers + missing ST elevation). Reworked
the ECG feature (user-approved) into a clinician-first design:
- **Clinician structured ECG (primary, reliable):** tap-based rhythm/axis/rate/PR/QRS/QTc + 12-lead
  ST grid + impression → deterministic professional note (zero hallucination). Endpoint:
  `PATCH /api/ecg/{id}/structured` → `render_structured_ecg_note()`, sets review_status=CLINICIAN_CONFIRMED.
- **AI read = EXPERIMENTAL second look:** clearly labeled, doctor verifies against tracing.
- **3-pass consensus** (`merge_ecg_passes`): majority-vote rhythm, UNION ST-elevation leads
  (never drop a STE a pass saw), flag disagreement with vote counts. `POST /api/ecg/analyze` runs 3x.
- **Safety net** (`enforce_ischemia_safety`): guarantees any detected ST elevation surfaces as a
  HIGH-PRIORITY urgent flag; negation-aware so clean ECGs don't get false alarms.
- Files: backend `cardio_data.py` (ECG_SYSTEM, merge_ecg_passes, enforce_ischemia_safety,
  render_structured_ecg_note), `server.py` (ecg_analyze consensus, ecg_structured);
  frontend `app/ecg/[id].tsx` (consensus banner, ischemia card, structured entry UI).

## Iteration 5 (June 2026) — features + unlimited docs
- **Unlimited document generation:** removed free-tier caps. `generate_document` now tracks usage
  (admin monitoring) but never blocks; added `_burst_ok` in-memory burst guard (30/60s → 429) for
  abuse protection. `/usage` returns `{ai_limit:null, unlimited:true}`. `/admin/usage` (role=admin or
  HOSPITAL) aggregates doc-gen activity. FREE plan now advertises "Unlimited AI documents".
- **Favourite complaints:** `GET/POST /complaints/favourites` (db.user_prefs). Picker shows a "Pinned"
  section + per-row star toggle.
- **ECG Lead Map:** `src/components/EcgLeadMap.tsx` (react-native-svg) — heart schematic + 12-lead grid
  coloured by ST status; on `/ecg/[id]` it live-updates from the clinician ST grid, else AI read.
- **Serial ECG Timeline:** `/ecg/timeline/[patientId]` side-by-side comparison (oldest→newest);
  reachable from the cardio screen when a patient has >=2 ECGs.

## Iteration 6 (June 2026) — admin + reorder + ischemia alert + trend marks
- **Admin dashboard (beta):** whitelisted email (vishalraj14dec@gmail.com; extend via ADMIN_EMAILS env)
  gets role=admin on login. `is_admin()` helper; `/auth/me` returns is_admin. Endpoints `/admin/overview`,
  `/admin/users`, `/admin/usage` (403 for non-admins). Screen `app/admin.tsx` (platform totals, monthly
  activity, per-user breakdown); entry button on Profile for admins only.
- **Reorder pinned complaints:** `PUT /complaints/favourites/order` (dedupes, preserves order). Drag
  screen `app/complaints/pinned.tsx` (react-native-draggable-flatlist); "Reorder" link in picker.
- **Ischemia alert:** patient detail returns `ischemia_alert` when any CONFIRMED ECG has ST elevation;
  red tappable banner on `patient/[id].tsx` → opens that ECG.
- **Timeline trend marks:** ECG timeline highlights values that changed vs the previous study.
- Doc generation remains unlimited; usage tracked for admin monitoring.

## Part 2 hardening (done)
- 34 collections = 33 data + 1 migration log (rollback keeps log)
- clinical/access.py ClinicalRepo enforces owner/permissions; clinical/integrity.py app-level refs; clinical/phi_guard.py blocks PHI on knowledge writes + embedding_gate
- tests: backend/tests/test_clinical_guards.py (15 pass)
- Part 3 NOT started; awaiting approval

## Part 3 rebuild (step-by-step, user approves each screen) — status
- DONE + user-approved: Security hardening (ADMIN_EMAILS env only, CORS regex restricted, /files owner + linked patient/encounter + deleted check), PHI guard first/last name fix
- DONE + approved: Screen 1 New encounter (/history/new) — all 170 legacy chief complaints (search, pinned favourites, categories) + free text; Screen 2 Checklist (/history/[id]/checklist) — 6 states, distinct dashed style for unknown/N-A, serialized optimistic saves, duration = slider + exact number + unit (templates v2; v1 retained)
- Hub /history/[id]: links to checklist, vitals, existing Cardio workup (POST /api/clinical/encounters/{id}/cardio-link creates/reuses linked legacy encounter) and Serial ECG timeline
- DONE, user asked for change: Screen 3 Vitals (/history/[id]/vitals) basic vitals
- NEXT (user request, very large): replace/extend Vitals with full PULSE & BP EXAMINATION MODULE per user spec (radial pulse rate/rhythm/volume/character/wall, bilateral + radio-femoral, 8 peripheral pulses with diagram + carotid warning, special pulses incl. pulsus paradoxus calc, BP prep checklist, equipment/cuff guidance, palpatory + auscultatory/Korotkoff, PP & MAP, inter-arm diff, orthostatic 3-stage with flags, auscultatory gap, possible-association interpretation (not diagnosis), note generator (no blank->normal, editable, copy/PDF), educational + viva/MCQ mode, autosave, tests for calculations). Store per patient_id + encounter, audited, modular (medios-api `app/clinical/pulse_bp.py` suggested).
- PENDING screens after that: Background history, Exam findings, History summary (backend APIs already exist + tested: tests/test_part3_encounters.py 28 pass, test_clinical_guards.py 15 pass; run with -n 0)
- Final Part 3 report (sections A–O) still to deliver; STOP before Part 4
- DONE (awaiting user review): Pulse & BP module — medios-api `app/clinical/pulse_bp.py` (SPEC, validate, calculate, associations, note), APIs GET /api/clinical/pulse-bp/spec, POST /api/clinical/pulse-bp/preview, GET/PUT /api/clinical/encounters/{id}/pulse-bp (append-only revisions in encounter_observations kind=pulse_bp), screen /history/[id]/pulse-bp (autosave, live calcs, flags, possible associations, editable note + copy). Tests: tests/test_pulse_bp.py
- DONE (awaiting user review): Screen 4 Background history /history/[id]/background
- Pulse&BP NOT yet built: illustrations/diagrams, full educational sections per parameter, viva/MCQ mode, PDF export of note
- Remaining: Exam findings screen, History summary screen, final Part 3 report
- DONE: Exam findings (/history/[id]/exam), History summary (/history/[id]/summary, AI draft labelled, clinician edit = new version, Pulse&BP note included), hub complete/reopen controls. Testing agent iteration_7: all flows pass; fixed raw labels, linked cardio encounter (status in_progress, synced to complete), Chip minHeight 44, clinician-reviewed badge, a11y pressed state.
- PART 3 COMPLETE — awaiting user approval before Part 4. Known minor: background state chips not dashed-styled, no confirm on "Mark error", toast overlaps header, Pulse&BP education/viva/illustrations/PDF not built.
- DONE (fork session): DB wiped of all patients/encounters/meds/docs/attachments/ECGs per user; demo seed re-creates 3 demo patients for demo account only.
- DONE: Pulse & BP adult reference ranges + coloured flags (field_flags, calc_flags, bp_category ACC/AHA 2017, MAP, PP, cuff-size check, urgent flags); paediatric (<18) = adult ranges NOT applied (info flag + note wording); Learn mode (definition/technique/normal/abnormal per section + reference table) and Viva mode (21 Q&A, reveal, known score, filters) — backend/clinical/pulse_bp_edu.py, frontend src/components/pulsebp/*. Autosave skips unchanged; 409 reloads latest. Testing iteration_8: all pass.
- Part 3 Final Report: docs/PART3_FINAL_REPORT.md. STOP before Part 4.
- Still not built: Pulse&BP illustrations/diagrams, MCQ mode, PDF export of note.
- DONE: Pulse & BP PDF export (expo-print/sharing) and child ranges (PALS HR bands, AAP 2017 simplified BP table by age/sex, PALS hypotension).
- DONE Part 4 — Knowledge engine + hybrid RAG foundation. Report: docs/PART4_FINAL_REPORT.md. Seed all awaiting_review for user approval. STOP before Part 5.
- DONE: Treatment guidelines engine. ICMR 2019 "Treatment Guidelines for Antimicrobial Use in Common Syndromes" (official PDF, 206 p) = chief guideline; AI-extracted logic map per syndrome (sepsis, CAP, malaria, dengue, enteric fever, scrub typhus, leptospirosis, UTI, meningitis; COPD not covered by ICMR) — every item has PDF page + verbatim quote verified against the page; status awaiting_review (enteric fever approved in testing by reviewer2).
- Hospitals (organizations): create/join by invite code; hospital admin uploads own guideline -> AI compares with ICMR -> differences accepted/rejected one by one -> apply creates hospital logic version (requires approved ICMR base). ICMR never modified. Gujarat STG 2013 (user upload) ingested for "Demo Hospital (Gujarat STG)" (admin reviewer1); diff sets open for sepsis 7, CAP 7, malaria 11, dengue 9, lepto 9, UTI 11, meningitis 8; enteric fever applied (1).
- Files: backend/clinical/guideline_logic.py, guideline_api.py; frontend app/guidelines/{index,[key],diff/[id]}.tsx; encounter hub link. Collections: organizations, guideline_logic, guideline_diffs, guideline_jobs.
- Note: AI jobs run as background tasks; a backend restart marks running jobs failed (re-run).
- Part 4 Final Report delivered incl. guidelines addendum. STOP — awaiting user approval before Part 5.
