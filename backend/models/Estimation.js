const mongoose = require('mongoose');

const estimationSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    instanceType: { type: String, required: true },
    hours: { type: Number, required: true },
    storage: { type: Number, required: true },
    totalCost: { type: Number, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Estimation', estimationSchema);
