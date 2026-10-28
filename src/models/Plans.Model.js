import mongoose from 'mongoose';

const planSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  price: {
    type: String,
    required: false,
  },
  amountInPaise: {
    type: Number,
    required: false,
    default: 230000,
  },
  gstInclusive: {
    type: Boolean,
    default: true,
  },
  billingPeriod: {
    type: String,
    enum: ['yearly', 'monthly'],
    default: 'yearly',
  },
  trialDays: {
    type: Number,
    default: 30,
  },
  currency: {
    type: String,
    default: 'INR',
  },
  active: {
    type: Boolean,
    default: true,
  },
  features: {
    type: String,
    required: false,
  },
  priceType: {
    type: String,
    required: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const Plan = mongoose.model('Plan', planSchema);

export default Plan;
