const express = require('express');
const router = express.Router();
const db = require('../db/db');
const { requireAuth, requireReceptionistOrDoctorAuth } = require('./auth');

// GET /api/patients  — all patients
router.get('/', requireReceptionistOrDoctorAuth, async (req, res) => {
  try {
    const { search } = req.query;
    let sql = 'SELECT * FROM patients';
    let params = [];
    if (search) {
      sql += ' WHERE name ILIKE $1 OR phone ILIKE $1 OR chief_complaint ILIKE $1';
      params = [`%${search}%`];
    }
    sql += ' ORDER BY created_at DESC';
    const { rows } = await db.query(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// IDOR Protection Middleware
function requirePatientOrDoctorAuth(req, res, next) {
  const isDoctor = req.session && req.session.isDoctor;
  const isReceptionist = req.session && req.session.isReceptionist;
  const isSelfPatient = req.session && req.session.patientId && req.session.patientId === req.params.id;
  
  if (isDoctor || isReceptionist || isSelfPatient) {
    return next();
  }
  return res.status(403).json({ error: 'Access denied: You do not have permission to access this patient record' });
}

// GET /api/patients/lookup — public search for returning patients
router.get('/lookup', async (req, res) => {
  try {
    const { id, phone } = req.query;
    if (!id || !phone) return res.status(400).json({ error: 'Patient ID and Registered Phone Number are required' });
    const queryId = id.trim();
    const queryPhone = phone.trim();
    const { rows } = await db.query(
      `SELECT id, name, age, age_unit, gender, phone, email, blood_group, address, chief_complaint, history, notes, vitals, proforma_data 
       FROM patients 
       WHERE id = $1 AND phone = $2 LIMIT 1`,
      [queryId, queryPhone]
    );
    if (!rows.length) return res.status(404).json({ error: 'No matching patient found with that ID and Phone combination' });
    
    // Save patientId in session to prevent IDOR in subsequent calls
    req.session.patientId = rows[0].id;
    
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/patients/:id  — single patient + timeline + prescriptions + documents
router.get('/:id', requirePatientOrDoctorAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM patients WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Patient not found' });
    const patient = rows[0];

    // Restrict clinical details for receptionists
    if (req.session && req.session.isReceptionist) {
      patient.history = '*** Restricted ***';
      patient.notes = '*** Restricted ***';
      patient.vitals = {};
      patient.proforma_data = {};
      return res.json({ ...patient, timeline: [], prescriptions: [], documents: [] });
    }

    const { rows: timelineRows } = await db.query(
      'SELECT * FROM timeline WHERE patient_id=$1 ORDER BY visit_date DESC', [req.params.id]);
    const timeline = timelineRows.slice().sort((a, b) => {
      const da = new Date(a.visit_date || a.created_at || 0).getTime();
      const dbTime = new Date(b.visit_date || b.created_at || 0).getTime();
      if (dbTime !== da) return dbTime - da;
      const ca = new Date(a.created_at || 0).getTime();
      const cb = new Date(b.created_at || 0).getTime();
      if (cb !== ca) return cb - ca;
      return String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
    });
    const { rows: prescriptions } = await db.query(
      'SELECT * FROM prescriptions WHERE patient_id=$1 ORDER BY issued_at DESC', [req.params.id]);
    const { rows: documents } = await db.query(
      'SELECT * FROM patient_documents WHERE patient_id=$1 ORDER BY uploaded_at DESC', [req.params.id]);
    res.json({ ...patient, timeline, prescriptions, documents });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/patients  — create
router.post('/', requireReceptionistOrDoctorAuth, async (req, res) => {
  try {
    const { name,age,age_unit,gender,phone,email,blood_group,address,chief_complaint,history,notes,vitals,proforma_data,hahnemannian_classification } = req.body;
    const validAgeUnit = ['days', 'months', 'years'].includes((age_unit || '').toLowerCase()) ? age_unit.toLowerCase() : 'years';
    const { rows } = await db.query(
      `INSERT INTO patients (name,age,age_unit,gender,phone,email,blood_group,address,chief_complaint,history,notes,vitals,proforma_data,hahnemannian_classification)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [name,age,validAgeUnit,gender,phone,email,blood_group,address,chief_complaint,history,notes,JSON.stringify(vitals||{}),JSON.stringify(proforma_data||{}),hahnemannian_classification || '']
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/patients/:id  — update
router.put('/:id', requireReceptionistOrDoctorAuth, async (req, res) => {
  try {
    let { name,age,age_unit,gender,phone,email,blood_group,address,chief_complaint,history,notes,vitals,proforma_data,hahnemannian_classification } = req.body;
    const validAgeUnit = ['days', 'months', 'years'].includes((age_unit || '').toLowerCase()) ? age_unit.toLowerCase() : 'years';
    
    // Prevent receptionists from overwriting medical fields
    if (req.session && req.session.isReceptionist) {
      const { rows: existing } = await db.query('SELECT history, notes, vitals, proforma_data FROM patients WHERE id=$1', [req.params.id]);
      if (existing.length) {
        history = existing[0].history;
        notes = existing[0].notes;
        vitals = typeof existing[0].vitals === 'string' ? JSON.parse(existing[0].vitals) : existing[0].vitals;
        proforma_data = typeof existing[0].proforma_data === 'string' ? JSON.parse(existing[0].proforma_data) : existing[0].proforma_data;
      }
    }
    const { rows } = await db.query(
      `UPDATE patients SET name=$1,age=$2,age_unit=$3,gender=$4,phone=$5,email=$6,blood_group=$7,
       address=$8,chief_complaint=$9,history=$10,notes=$11,vitals=$12,proforma_data=$13,hahnemannian_classification=$14,last_visit=NOW()
       WHERE id=$15 RETURNING *`,
      [name,age,validAgeUnit,gender,phone,email,blood_group,address,chief_complaint,history,notes,JSON.stringify(vitals||{}),JSON.stringify(proforma_data||{}),hahnemannian_classification || '',req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Patient not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/patients/:id
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM patients WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/patients/:id/timeline  — add timeline entry
router.post('/:id/timeline', requireAuth, async (req, res) => {
  try {
    const {
      visit_date,
      note,
      remedy,
      potency,
      dosage,
      visit_type,
      progress,
      observations,
      next_followup
    } = req.body;
    const { rows } = await db.query(
      `INSERT INTO timeline (patient_id,visit_date,note,remedy,potency,dosage,visit_type,progress,observations,next_followup)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        req.params.id,
        visit_date || new Date().toISOString().split('T')[0],
        note || '',
        remedy || '',
        potency || '',
        dosage || '',
        visit_type || 'follow_up',
        progress || '',
        observations || '',
        next_followup || null
      ]
    );
    await db.query('UPDATE patients SET last_visit=NOW() WHERE id=$1', [req.params.id]);
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/patients/:id/timeline/:tid  — update timeline entry
router.put('/:id/timeline/:tid', requireAuth, async (req, res) => {
  try {
    const { rows: existing } = await db.query('SELECT * FROM timeline WHERE id=$1', [req.params.tid]);
    if (!existing.length || String(existing[0].patient_id) !== String(req.params.id)) {
      return res.status(404).json({ error: 'Timeline visit entry not found' });
    }
    const {
      visit_date,
      note,
      remedy,
      potency,
      dosage,
      visit_type,
      progress,
      observations,
      next_followup
    } = req.body;
    const { rows } = await db.query(
      `UPDATE timeline SET visit_date=$1, note=$2, remedy=$3, potency=$4, dosage=$5, visit_type=$6, progress=$7, observations=$8, next_followup=$9
       WHERE id=$10 RETURNING *`,
      [
        visit_date || existing[0].visit_date || new Date().toISOString().split('T')[0],
        note !== undefined ? (note || '') : (existing[0].note || ''),
        remedy !== undefined ? (remedy || '') : (existing[0].remedy || ''),
        potency !== undefined ? (potency || '') : (existing[0].potency || ''),
        dosage !== undefined ? (dosage || '') : (existing[0].dosage || ''),
        visit_type || existing[0].visit_type || 'follow_up',
        progress !== undefined ? (progress || '') : (existing[0].progress || ''),
        observations !== undefined ? (observations || '') : (existing[0].observations || ''),
        next_followup !== undefined ? (next_followup || null) : (existing[0].next_followup || null),
        req.params.tid
      ]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/patients/:id/timeline/:tid  — delete timeline entry
router.delete('/:id/timeline/:tid', requireAuth, async (req, res) => {
  try {
    const { rows: existing } = await db.query('SELECT * FROM timeline WHERE id=$1', [req.params.tid]);
    if (!existing.length || String(existing[0].patient_id) !== String(req.params.id)) {
      return res.status(404).json({ error: 'Timeline visit entry not found' });
    }
    await db.query('DELETE FROM timeline WHERE id=$1', [req.params.tid]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/patients/:id/prescriptions  — add prescription
router.post('/:id/prescriptions', requireAuth, async (req, res) => {
  try {
    const { medicines, instructions, follow_up, patient_name } = req.body;
    const { rows } = await db.query(
      `INSERT INTO prescriptions (patient_id,patient_name,medicines,instructions,follow_up)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.params.id, patient_name, JSON.stringify(medicines||[]), instructions, follow_up]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/patients/:id/prescriptions/:rid
router.delete('/:id/prescriptions/:rid', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM prescriptions WHERE id=$1 AND patient_id=$2', [req.params.rid, req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Document Upload & History Routes ────────────────────
// GET /api/patients/:id/documents - list documents
router.get('/:id/documents', requirePatientOrDoctorAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT * FROM patient_documents WHERE patient_id=$1 ORDER BY uploaded_at DESC',
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/patients/:id/documents - create/upload document (base64)
router.post('/:id/documents', requirePatientOrDoctorAuth, async (req, res) => {
  try {
    const { doc_name, file_path, uploaded_by, notes } = req.body;
    if (!doc_name || !file_path) {
      return res.status(400).json({ error: 'Document name and file are required.' });
    }
    const { rows } = await db.query(
      `INSERT INTO patient_documents (patient_id, doc_name, file_path, uploaded_by, notes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.params.id, doc_name, file_path, uploaded_by || 'patient', notes || '']
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/patients/:id/documents/:docId - update document notes/name (doctor only)
router.put('/:id/documents/:docId', requireAuth, async (req, res) => {
  try {
    const { doc_name, notes } = req.body;
    const { rows } = await db.query(
      `UPDATE patient_documents SET doc_name=$1, notes=$2
       WHERE id=$3 AND patient_id=$4 RETURNING *`,
      [doc_name, notes || '', req.params.docId, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Document not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/patients/:id/documents/:docId - delete document (doctor only)
router.delete('/:id/documents/:docId', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM patient_documents WHERE id=$1 AND patient_id=$2', [req.params.docId, req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;

