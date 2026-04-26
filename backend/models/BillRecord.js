const mongoose = require('mongoose');

const billRecordSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    totalCost: { type: Number, required: true },
    rowCount: { type: Number, required: true },
    serviceCount: { type: Number, required: true },
    byService: [{ name: String, cost: Number }],
    byMonth: [{ month: String, cost: Number }],
    byProvider: [{ name: String, value: Number }],
    byRegion: [{ name: String, cost: Number }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('BillRecord', billRecordSchema);
