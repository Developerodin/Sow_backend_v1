import mongoose from 'mongoose';

const appConfigSchema = mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      default: 'default',
    },
    liveSummaryWindowDays: {
      type: Number,
      default: 3,
      min: 1,
      max: 14,
    },
    membershipEnforcement: {
      type: Boolean,
      default: false,
    },
    targetedRatePush: {
      type: Boolean,
      default: true,
    },
    defaultTrialDays: {
      type: Number,
      default: 30,
      min: 0,
      max: 365,
    },
    yearlyMembershipAmountInPaise: {
      type: Number,
      default: 230000,
    },
    gstInclusive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

const AppConfig = mongoose.model('AppConfig', appConfigSchema);

export default AppConfig;
