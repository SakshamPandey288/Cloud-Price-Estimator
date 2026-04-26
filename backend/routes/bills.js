const express = require('express');
const router = express.Router();
const BillRecord = require('../models/BillRecord');

// POST /api/bills — save analysed bill to DB
router.post('/bills', async (req, res) => {
  const { filename, totalCost, rowCount, serviceCount, byService, byMonth, byProvider, byRegion } = req.body;

  if (!filename || totalCost == null) {
    return res.status(400).json({ error: 'filename and totalCost are required.' });
  }

  try {
    const record = await BillRecord.create({ filename, totalCost, rowCount, serviceCount, byService, byMonth, byProvider, byRegion });
    res.json(record);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save bill.' });
  }
});

// GET /api/bills — list all saved bills
router.get('/bills', async (req, res) => {
  try {
    const bills = await BillRecord.find().sort({ createdAt: -1 }).limit(50);
    res.json(bills);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch bills.' });
  }
});

// DELETE /api/bills/:id
router.delete('/bills/:id', async (req, res) => {
  try {
    await BillRecord.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete bill.' });
  }
});

module.exports = router;
