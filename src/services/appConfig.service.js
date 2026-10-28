import AppConfig from '../models/AppConfig.model.js';

const DEFAULT_KEY = 'default';

export const getOrCreateAppConfig = async () => {
  let config = await AppConfig.findOne({ key: DEFAULT_KEY });
  if (!config) {
    config = await AppConfig.create({ key: DEFAULT_KEY });
  }
  return config;
};

export const updateAppConfig = async (updates = {}) => {
  const allowed = [
    'liveSummaryWindowDays',
    'membershipEnforcement',
    'targetedRatePush',
    'defaultTrialDays',
    'yearlyMembershipAmountInPaise',
    'gstInclusive',
  ];

  const $set = {};
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      $set[key] = updates[key];
    }
  }

  if ($set.liveSummaryWindowDays !== undefined) {
    const days = Number($set.liveSummaryWindowDays);
    if (!Number.isFinite(days) || days < 1 || days > 14) {
      const err = new Error('liveSummaryWindowDays must be between 1 and 14');
      err.statusCode = 400;
      throw err;
    }
    $set.liveSummaryWindowDays = Math.floor(days);
  }

  const config = await AppConfig.findOneAndUpdate(
    { key: DEFAULT_KEY },
    { $set },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  return config;
};
