const express = require('express');
const router = express.Router();
const db = require('../db/db');
const { requireAuth } = require('./auth');

// GET /api/bills — Fetch all bills
router.get('/', requireAuth, async (req, res) => {
  try {
    const { patient_id } = req.query;
    let sql = 'SELECT * FROM bills';
    const params = [];
    if (patient_id) {
      sql += ' WHERE patient_id = $1';
      params.push(patient_id);
    }
    sql += ' ORDER BY created_at DESC';
    const { rows } = await db.query(sql, params);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/bills — Create a new bill
router.post('/', requireAuth, async (req, res) => {
  try {
    const { patient_id, patient_name, appt_charges, med_charges, is_first_visit, notes, status, payment_mode } = req.body;
    if (!patient_name) {
      return res.status(400).json({ error: 'Patient name is required' });
    }

    const apptChg = parseFloat(appt_charges) || 0;
    const medChg = parseFloat(med_charges) || 0;
    const total = apptChg + medChg;
    const firstVisit = !!is_first_visit;
    const mode = (payment_mode === 'online') ? 'online' : 'cash';

    // Use db.js uniform query engine
    const { rows } = await db.query(
      `INSERT INTO bills (patient_id, patient_name, appt_charges, med_charges, total_amount, is_first_visit, notes, status, payment_mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [patient_id || null, patient_name, apptChg, medChg, total, firstVisit, notes || '', status || 'received', mode]
    );

    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PATCH /api/bills/:id/status — Update a bill's payment status
router.patch('/:id/status', requireAuth, async (req, res) => {
  try {
    const { status } = req.body;
    if (!status || !['pending', 'received'].includes(status)) {
      return res.status(400).json({ error: 'Valid status is required' });
    }
    await db.query('UPDATE bills SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true, status });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PATCH /api/bills/:id/mode — Update a bill's payment mode
router.patch('/:id/mode', requireAuth, async (req, res) => {
  try {
    const { payment_mode } = req.body;
    if (!payment_mode || !['cash', 'online'].includes(payment_mode)) {
      return res.status(400).json({ error: 'Valid payment mode is required (cash or online)' });
    }
    await db.query('UPDATE bills SET payment_mode = $1 WHERE id = $2', [payment_mode, req.params.id]);
    res.json({ success: true, payment_mode });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/bills/:id — Rectify bill (amount, payment method, status, notes)
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const { appt_charges, med_charges, payment_mode, status, notes } = req.body;
    const apptChg = parseFloat(appt_charges) || 0;
    const medChg = parseFloat(med_charges) || 0;
    const total = apptChg + medChg;
    const mode = (payment_mode === 'online') ? 'online' : 'cash';
    const billStatus = (status === 'pending') ? 'pending' : 'received';

    await db.query(
      `UPDATE bills 
       SET appt_charges = $1, med_charges = $2, total_amount = $3, payment_mode = $4, status = $5, notes = $6 
       WHERE id = $7`,
      [apptChg, medChg, total, mode, billStatus, notes || '', req.params.id]
    );

    res.json({
      success: true,
      id: req.params.id,
      appt_charges: apptChg,
      med_charges: medChg,
      total_amount: total,
      payment_mode: mode,
      status: billStatus,
      notes: notes || ''
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PATCH /api/bills/:id — General update for status, amount, and/or payment mode
router.patch('/:id', requireAuth, async (req, res) => {
  try {
    const { status, payment_mode, appt_charges, med_charges, notes } = req.body;
    const updates = [];
    const params = [];
    let idx = 1;

    let apptChg = null;
    let medChg = null;

    if (appt_charges !== undefined) {
      apptChg = parseFloat(appt_charges) || 0;
      updates.push(`appt_charges = $${idx++}`);
      params.push(apptChg);
    }
    if (med_charges !== undefined) {
      medChg = parseFloat(med_charges) || 0;
      updates.push(`med_charges = $${idx++}`);
      params.push(medChg);
    }
    if (apptChg !== null || medChg !== null) {
      const currentRes = await db.query('SELECT * FROM bills WHERE id = $1', [req.params.id]);
      const current = currentRes.rows[0] || {};
      const finalAppt = apptChg !== null ? apptChg : (parseFloat(current.appt_charges) || 0);
      const finalMed = medChg !== null ? medChg : (parseFloat(current.med_charges) || 0);
      updates.push(`total_amount = $${idx++}`);
      params.push(finalAppt + finalMed);
    }
    if (status && ['pending', 'received'].includes(status)) {
      updates.push(`status = $${idx++}`);
      params.push(status);
    }
    if (payment_mode && ['cash', 'online'].includes(payment_mode)) {
      updates.push(`payment_mode = $${idx++}`);
      params.push(payment_mode);
    }
    if (notes !== undefined) {
      updates.push(`notes = $${idx++}`);
      params.push(notes || '');
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields provided to update' });
    }

    params.push(req.params.id);
    await db.query(`UPDATE bills SET ${updates.join(', ')} WHERE id = $${idx}`, params);
    res.json({ success: true, status, payment_mode });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/bills/:id — Delete a bill
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM bills WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
