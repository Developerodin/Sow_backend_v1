import mongoose from 'mongoose';

const paymentEventSchema = mongoose.Schema(
  {
    paymentOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentOrder',
      required: false,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'B2BUser',
      required: false,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'captured',
        'failed',
        'refunded',
        'verify_attempt',
        'activation',
        'orphan_razorpay_order',
        'webhook',
      ],
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: ['verify', 'webhook', 'system'],
      default: 'system',
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: false,
    },
  },
  { timestamps: true }
);

const PaymentEvent = mongoose.model('PaymentEvent', paymentEventSchema);

export default PaymentEvent;