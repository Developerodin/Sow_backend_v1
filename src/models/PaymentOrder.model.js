import mongoose from 'mongoose';

const paymentOrderSchema = mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'B2BUser',
      required: true,
      index: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Plan',
      required: false,
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    receipt: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['created', 'paid', 'failed', 'refunded', 'cancelled'],
      default: 'created',
      index: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    razorpayPaymentId: {
      type: String,
      sparse: true,
      unique: true,
    },
    razorpaySignature: {
      type: String,
      required: false,
    },
    webhookPayload: {
      type: mongoose.Schema.Types.Mixed,
      required: false,
    },
    paidAt: { type: Date },
    failedAt: { type: Date },
    refundedAt: { type: Date },
    failureReason: { type: String },
    activationApplied: { type: Boolean, default: false },
    lastWebhookEvent: { type: String },
    refundId: { type: String, sparse: true },
  },
  { timestamps: true }
);

const PaymentOrder = mongoose.model('PaymentOrder', paymentOrderSchema);

export default PaymentOrder;
