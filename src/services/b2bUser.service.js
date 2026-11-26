import B2BUser from '../models/b2bUser.modal.js';
import B2BKYC from '../models/b2buserKyc.model.js';
import { isKycRecordApproved } from './kycCompletion.service.js';
import ApiError from '../utils/ApiError.js';
import httpStatus from 'http-status';
import { getOrCreateAppConfig } from './appConfig.service.js';
import Order from '../models/B2bOrder.model.js';

const VALID_ROLES = ['Retailer', 'Wholesaler', 'Mediator', 'Factory'];

const buildTrialMembership = async () => {
  const config = await getOrCreateAppConfig();
  const trialDays = Number(config.defaultTrialDays) || 30;
  const trialStartsAt = new Date();
  const trialEndsAt = new Date(trialStartsAt);
  trialEndsAt.setDate(trialEndsAt.getDate() + trialDays);
  return {
    status: 'trial',
    trialStartsAt,
    trialEndsAt,
    currentPeriodStart: trialStartsAt,
    currentPeriodEnd: trialEndsAt,
  };
};

/**
 * Create a new B2B user
 * @param {Object} userBody
 * @returns {Promise<B2BUser>}
 */
const createB2BUser = async (userBody) => {
  if (Array.isArray(userBody.category)) {
    userBody.category = userBody.category.map((cat) =>
      typeof cat === 'string' ? { name: cat } : cat
    );
  } else {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Category must be an array');
  }

  if (await B2BUser.isPhoneNumberTaken(userBody.phoneNumber)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Phone number already registered');
  }
  if (userBody.email && (await B2BUser.isEmailTaken(userBody.email))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }

  // Trial membership starts only after KYC is approved.
  return B2BUser.create(userBody);
};

/**
 * Query for B2B users
 */
const queryB2BUsers = async (filter, options) => {
  const users = await B2BUser.paginate(filter, options);
  return users;
};

/**
 * Get B2B user by ID
 */
const getB2BUserById = async (id) => {
  const user = await B2BUser.findById(id);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'B2B User not found');
  }
  return user;
};

/**
 * Get B2B user by phone number
 */
const getB2BUserByPhoneNumber = async (phoneNumber) => {
  return B2BUser.findOne({ phoneNumber });
};

/**
 * Get B2B user by email
 */
const getB2BUserByEmail = async (email) => {
  return B2BUser.findOne({ email });
};

/**
 * Update B2B user by ID — role switch preserves KYC, orders, phone, and account.
 */
const updateB2BUserById = async (userId, updateBody) => {
  const user = await getB2BUserById(userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'B2B User not found');
  }
  if (updateBody.phoneNumber && (await B2BUser.isPhoneNumberTaken(updateBody.phoneNumber, userId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Phone number already registered');
  }
  if (updateBody.email && (await B2BUser.isEmailTaken(updateBody.email, userId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }

  let roleChangeWarning = null;

  if (updateBody.registerAs !== undefined) {
    if (!VALID_ROLES.includes(updateBody.registerAs)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `registerAs must be one of: ${VALID_ROLES.join(', ')}`
      );
    }

    if (updateBody.registerAs !== user.registerAs) {
      const openOrders = await Order.countDocuments({
        $or: [{ orderBy: userId }, { orderTo: userId }],
        orderStatus: { $nin: ['Completed', 'Cancelled', 'Rejected'] },
      }).catch(() => 0);

      roleChangeWarning =
        openOrders > 0
          ? `Role changed from ${user.registerAs} to ${updateBody.registerAs}. ${openOrders} open order(s) remain unchanged.`
          : `Role changed from ${user.registerAs} to ${updateBody.registerAs}. KYC and history preserved.`;

      user.previousRegisterAs = user.registerAs;
      user.roleChangedAt = new Date();
      user.registerAs = updateBody.registerAs;
      delete updateBody.registerAs;
    }
  }

  Object.assign(user, updateBody);
  await user.save();

  const result = user.toJSON ? user.toJSON() : user;
  if (roleChangeWarning) {
    result.roleChangeWarning = roleChangeWarning;
  }
  return result;
};

/**
 * Delete B2B user by ID
 */
const deleteB2BUserById = async (userId) => {
  const user = await getB2BUserById(userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'B2B User not found');
  }
  await user.remove();
  return user;
};

const isUserKycApproved = async (user) => {
  if (!user) return false;
  if (user.isKYCVerified) return true;

  const userId = user._id || user.id;
  let kyc = await B2BKYC.findOne({ userId }).lean();
  if (!kyc && userId) {
    kyc = await B2BKYC.findOne({ userId: String(userId) }).lean();
  }

  const approved = isKycRecordApproved(kyc);
  if (approved && !user.isKYCVerified) {
    await B2BUser.findByIdAndUpdate(userId, { isKYCVerified: true });
  }
  return approved;
};


const hasMembershipStarted = (membership) => {
  const status = membership?.status;
  if (status === 'active' || status === 'expired' || status === 'cancelled') return true;
  if (status === 'trial' && (membership.trialStartsAt || membership.trialEndsAt)) return true;
  return false;
};

/**
 * Start the 30-day trial only after KYC approval. Never restart a trial
 * that already ran or a paid / expired membership.
 */
const startTrialAfterKycApproval = async (userId) => {
  const user = await B2BUser.findById(userId);
  if (!user) return null;

  user.isKYCVerified = true;
  if (!hasMembershipStarted(user.membership)) {
    user.membership = await buildTrialMembership();
  }
  await user.save();
  return user;
};

/**
 * Ensure KYC-approved users without membership get a one-time trial.
 */
const ensureMembershipTrial = async (user) => {
  if (hasMembershipStarted(user.membership)) {
    return user;
  }
  const kycApproved = await isUserKycApproved(user);
  if (!kycApproved) {
    return user;
  }
  if (!user.isKYCVerified) {
    user.isKYCVerified = true;
  }
  user.membership = await buildTrialMembership();
  await user.save();
  return user;
};

export {
  createB2BUser,
  queryB2BUsers,
  getB2BUserById,
  getB2BUserByPhoneNumber,
  getB2BUserByEmail,
  updateB2BUserById,
  deleteB2BUserById,
  ensureMembershipTrial,
  startTrialAfterKycApproval,
  isUserKycApproved,
  buildTrialMembership,
  VALID_ROLES,
};
