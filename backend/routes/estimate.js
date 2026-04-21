const express = require('express');
const router = express.Router();
const Estimation = require('../models/Estimation');

const INSTANCE_RATES = {
  small: 0.02,
  medium: 0.05,
  large: 0.10,
};
const STORAGE_RATE = 0.01; // per GB per month

// POST /api/estimate
router.post('/estimate', async (req, res) => {
  const { provider, instanceType, hours, storage } = req.body;

  if (!provider || !instanceType || hours == null || storage == null) {
    return res.status(400).json({ error: 'All fields are required.' });
  }

  const hourlyRate = INSTANCE_RATES[instanceType];
  if (!hourlyRate) {
    return res.status(400).json({ error: 'Invalid instance type.' });
  }

  const computeCost = hourlyRate * Number(hours);
  const storageCost = STORAGE_RATE * Number(storage);
  const totalCost = parseFloat((computeCost + storageCost).toFixed(2));

  try {
    const record = await Estimation.create({
      provider,
      instanceType,
      hours: Number(hours),
      storage: Number(storage),
      totalCost,
    });

    res.json({
      provider,
      instanceType,
      hours: Number(hours),
      storage: Number(storage),
      computeCost: parseFloat(computeCost.toFixed(2)),
      storageCost: parseFloat(storageCost.toFixed(2)),
      totalCost,
      id: record._id,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save estimation.' });
  }
});

// GET /api/history
router.get('/history', async (req, res) => {
  try {
    const history = await Estimation.find().sort({ createdAt: -1 }).limit(20);
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch history.' });
  }
});

module.exports = router;
