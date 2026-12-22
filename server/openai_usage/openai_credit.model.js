import mongoose from 'mongoose';

// One top-up of the OpenAI account, entered by the super admin (super admin → OpenAI Credits).
// OpenAI has no API for the prepaid balance, so the balance is worked out from these entries
// and what OpenAI billed since (openai_credits.service.js).
const OpenAICreditSchema = new mongoose.Schema({
  amountUsd: { type: Number, required: true, min: 0.01, max: 1000000 },
  addedAt:   { type: Date, required: true },                      // the day the credit was added (India day start)
  note:      { type: String, default: '', trim: true, maxlength: 200 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

OpenAICreditSchema.index({ addedAt: -1 });

export default mongoose.model('OpenAICredit', OpenAICreditSchema, 'openai_credit_additions');
