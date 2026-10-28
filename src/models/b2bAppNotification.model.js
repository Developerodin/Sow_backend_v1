import mongoose from 'mongoose';

const b2bAppNotificationSchema = mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'B2BUser',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    body: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ['kyc_reminder', 'mandi_rate_update', 'membership', 'system', 'role_change'],
      default: 'system',
      index: true,
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

b2bAppNotificationSchema.index({ userId: 1, createdAt: -1 });

const B2BAppNotification = mongoose.model('B2BAppNotification', b2bAppNotificationSchema);

export default B2BAppNotification;
