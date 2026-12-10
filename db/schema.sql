-- ═══════════════════════════════════════════════════════
--  Dr. Hiral Mehta Homeopathy Portal — PostgreSQL Schema
-- ═══════════════════════════════════════════════════════

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Patients ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS patients (
  id            TEXT PRIMARY KEY DEFAULT 'PAT-' || upper(substr(md5(random()::text), 1, 8)),
  name          TEXT NOT NULL,
  age           INTEGER,
  age_unit      TEXT DEFAULT 'years',
  gender        TEXT,
  phone         TEXT,
  email         TEXT,
  blood_group   TEXT,
  address       TEXT,
  chief_complaint TEXT,
  history       TEXT,
  notes         TEXT,
  vitals        JSONB DEFAULT '{}',
  proforma_data JSONB DEFAULT '{}',
  hahnemannian_classification TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  last_visit    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Patient Timeline ──────────────────────────────────
CREATE TABLE IF NOT EXISTS timeline (
  id            SERIAL PRIMARY KEY,
  patient_id    TEXT REFERENCES patients(id) ON DELETE CASCADE,
  visit_date    DATE DEFAULT CURRENT_DATE,
  visit_type    TEXT DEFAULT 'follow_up',
  progress      TEXT,
  observations  TEXT,
  note          TEXT,
  remedy        TEXT,
  potency       TEXT,
  dosage        TEXT,
  next_followup DATE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Appointments ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS appointments (
  id            TEXT PRIMARY KEY DEFAULT 'APPT-' || upper(substr(md5(random()::text), 1, 8)),
  patient_name  TEXT NOT NULL,
  phone         TEXT,
  email         TEXT,
  appt_date     DATE NOT NULL,
  appt_time     TEXT NOT NULL,
  reason        TEXT,
  status        TEXT DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  reject_reason TEXT,
  patient_id    TEXT REFERENCES patients(id) ON DELETE SET NULL,
  mode          TEXT DEFAULT 'offline',
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Prescriptions ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS prescriptions (
  id            TEXT PRIMARY KEY DEFAULT 'RX-' || upper(substr(md5(random()::text), 1, 8)),
  patient_id    TEXT REFERENCES patients(id) ON DELETE CASCADE,
  patient_name  TEXT,
  medicines     JSONB DEFAULT '[]',
  instructions  TEXT,
  follow_up     DATE,
  issued_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ── Medicine Kits ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS medicine_kits (
  id          TEXT PRIMARY KEY DEFAULT 'KIT-' || upper(substr(md5(random()::text), 1, 8)),
  name        TEXT NOT NULL,
  description TEXT,
  slots       JSONB DEFAULT '[]',
  template    TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── Indexes ───────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(name);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appt_date);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
CREATE INDEX IF NOT EXISTS idx_timeline_patient ON timeline(patient_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON prescriptions(patient_id);


-- ── Patient Reviews ──────────────────────────────────
CREATE TABLE IF NOT EXISTS reviews (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  rating      INTEGER CHECK (rating BETWEEN 1 AND 5),
  text        TEXT NOT NULL,
  location    TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── Bug Reports ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS bug_reports (
  id          SERIAL PRIMARY KEY,
  description TEXT NOT NULL,
  status      TEXT DEFAULT 'pending',
  reported_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Patient Documents ────────────────────────────────
CREATE TABLE IF NOT EXISTS patient_documents (
  id          SERIAL PRIMARY KEY,
  patient_id  TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doc_name    TEXT NOT NULL,
  file_path   TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  notes       TEXT,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);


-- ── Medicine Stock ───────────────────────────────────
CREATE TABLE IF NOT EXISTS medicine_stock (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  abbreviation  TEXT,
  potency       TEXT,
  qty           REAL DEFAULT 0,
  unit          TEXT DEFAULT 'grams',
  reorder_needed BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Billing System ───────────────────────────────────
CREATE TABLE IF NOT EXISTS bills (
  id            TEXT PRIMARY KEY DEFAULT 'BILL-' || upper(substr(md5(random()::text), 1, 8)),
  patient_id    TEXT REFERENCES patients(id) ON DELETE CASCADE,
  patient_name  TEXT NOT NULL,
  bill_date     DATE DEFAULT CURRENT_DATE,
  appt_charges  REAL DEFAULT 0,
  med_charges   REAL DEFAULT 0,
  total_amount  REAL DEFAULT 0,
  is_first_visit BOOLEAN DEFAULT FALSE,
  notes         TEXT,
  status        TEXT DEFAULT 'received',
  payment_mode  TEXT DEFAULT 'cash',
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
-- ── Push Subscriptions ───────────────────────────────
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id            SERIAL PRIMARY KEY,
  endpoint      TEXT NOT NULL UNIQUE,
  p256dh        TEXT NOT NULL,
  auth          TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
