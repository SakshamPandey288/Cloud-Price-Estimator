require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const estimateRoutes = require('./routes/estimate');
const billRoutes = require('./routes/bills');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/cloudcost';

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use('/api', estimateRoutes);
app.use('/api', billRoutes);

app.get('/', (req, res) => {
  res.json({ message: 'Cloud Cost Estimator API running' });
});

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => console.error('MongoDB connection error:', err));
