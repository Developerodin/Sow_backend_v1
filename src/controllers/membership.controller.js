import { getOrCreateAppConfig } from '../services/appConfig.service.js';
import { ensureMembershipTrial, buildTrialMembership, isUserKycApproved } from '../services/b2bUser.service.js';
import B2BUser from '../models/b2bUser.modal.js';
import PaymentOrder from '../models/PaymentOrder.model.js';
import PaymentEvent from '../models/PaymentEvent.model.js';
import {
  resolveMembershipAccess,
  getActiveYearlyPlan,
  getRazorpayKeyId,
  createOrderForUser,
  verifyAndCommitPayment,
  handleRazorpayWebhook,
} from '../services/membershipPayment.service.js';

export const getMembershipStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    let user = await B2BUser.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const kycApproved = await isUserKycApproved(user);
    // Trial starts only after KYC approval (never restarts existing trial/active).
    if (kycApproved) {
      user = await ensureMembershipTrial(user);
    }
    const appConfig = await getOrCreateAppConfig();

    const now = new Date();
    if (
      user.membership?.status === 'trial' &&
      user.membership.trialEndsAt &&
      user.membership.trialEndsAt <= now
    ) {
      user.membership.status = 'expired';
      await user.save();
    } else if (
      user.membership?.status === 'active' &&
      user.membership.currentPeriodEnd &&
      user.membership.currentPeriodEnd <= now
    ) {
      user.membership.status = 'expired';
      await user.save();
    }

    const access = resolveMembershipAccess(user.membership, appConfig.membershipEnforcement);

    /**
     * Backend-first / old-app compatibility:
     * Older Collectors builds gate only on `hasAccess` and do not read `kycApproved`.
     * Until the new app is live, incomplete-KYC users must not be membership-blocked
     * (new app already fail-opens when !kycApproved; KYC modal handles them).
     */
    const hasAccess = kycApproved ? access.hasAccess : true;
    const accessReason = kycApproved
      ? access.reason
      : appConfig.membershipEnforcement
        ? 'kyc_pending'
        : access.reason;

    const plan = await getActiveYearlyPlan(user.membership?.planId);

    res.status(200).json({
      membership: user.membership,
      kycApproved,
      hasAccess,
      accessReason,
      membershipEnforcement: appConfig.membershipEnforcement,
      plan: {
        id: plan._id,
        name: plan.name,
        amountInPaise: plan.amountInPaise || appConfig.yearlyMembershipAmountInPaise || 230000,
        gstInclusive: plan.gstInclusive !== false,
        billingPeriod: plan.billingPeriod || 'yearly',
        trialDays: plan.trialDays || appConfig.defaultTrialDays || 30,
        currency: plan.currency || 'INR',
        features: plan.features,
      },
      razorpayKeyId: getRazorpayKeyId(),
    });
  } catch (error) {
    console.error('getMembershipStatus error:', error);
    res.status(500).json({ message: error.message });
  }
};

export const createMembershipOrder = async (req, res) => {
  try {
    const { userId, planId, idempotencyKey } = req.body;
    if (!userId || !idempotencyKey) {
      return res.status(400).json({ message: 'userId and idempotencyKey are required' });
    }

    const result = await createOrderForUser({ userId, planId, idempotencyKey });

    if (result.existing) {
      return res.status(200).json({
        message: 'Existing order returned (idempotent)',
        order: result.order,
        razorpayKeyId: result.razorpayKeyId,
        ...(result.localOnly ? { localOnly: true } : {}),
      });
    }

    if (result.localOnly) {
      return res.status(201).json({
        message: 'Order created (Razorpay keys not configured — local order)',
        order: result.order,
        razorpayKeyId: null,
        localOnly: true,
      });
    }

    return res.status(201).json({
      message: 'Order created',
      order: result.order,
      razorpayOrder: result.razorpayOrder,
      razorpayKeyId: result.razorpayKeyId,
    });
  } catch (error) {
    console.error('createMembershipOrder error:', error.response?.data || error.message);
    const status = error.statusCode || 500;
    res.status(status).json({
      message: error.message,
      details: error.response?.data,
    });
  }
};

export const verifyMembershipPayment = async (req, res) => {
  try {
    const { userId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
    if (!userId || !razorpayOrderId || !razorpayPaymentId) {
      return res.status(400).json({
        message: 'userId, razorpayOrderId, and razorpayPaymentId are required',
      });
    }

    const result = await verifyAndCommitPayment({
      userId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    });

    res.status(200).json({
      message: result.alreadyPaid ? 'Payment already verified' : 'Payment verified',
      membership: result.membership,
      order: result.order,
    });
  } catch (error) {
    console.error('verifyMembershipPayment error:', error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

export const razorpayWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || JSON.stringify(req.body);
    const result = await handleRazorpayWebhook(req.body, rawBody, signature);
    res.status(200).json(result);
  } catch (error) {
    console.error('razorpayWebhook error:', error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

export const adminGrantMembership = async (req, res) => {
  try {
    const { userId, days = 365, status = 'active' } = req.body;
    const user = await B2BUser.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const now = new Date();
    const end = new Date(now);
    end.setDate(end.getDate() + Number(days));

    user.membership = {
      ...(user.membership?.toObject?.() || user.membership || {}),
      status,
      currentPeriodStart: now,
      currentPeriodEnd: end,
      trialStartsAt: user.membership?.trialStartsAt || now,
      trialEndsAt: user.membership?.trialEndsAt || end,
    };
    await user.save();

    res.status(200).json({ message: 'Membership granted', membership: user.membership });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const migrateExistingUsersTrial = async (req, res) => {
  try {
    const users = await B2BUser.find({
      $or: [{ membership: { $exists: false } }, { 'membership.status': { $exists: false } }],
    });

    let updated = 0;
    for (const user of users) {
      user.membership = await buildTrialMembership();
      // eslint-disable-next-line no-await-in-loop
      await user.save();
      updated += 1;
    }

    res.status(200).json({ message: `Granted fresh trial to ${updated} users`, updated });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const listMemberships = async (req, res) => {
  try {
    const { status, registerAs, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (status) filter['membership.status'] = status;
    if (registerAs) filter.registerAs = registerAs;

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.max(1, parseInt(limit, 10));
    const [users, total] = await Promise.all([
      B2BUser.find(filter)
        .select('name phoneNumber registerAs membership businessName')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(Math.max(1, parseInt(limit, 10))),
      B2BUser.countDocuments(filter),
    ]);

    res.status(200).json({ users, total, page: Number(page), limit: Number(limit) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const listMembershipPaymentOrders = async (req, res) => {
  try {
    const { status, userId, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (userId) filter.userId = userId;

    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const skip = (pageNum - 1) * limitNum;

    const [orders, total] = await Promise.all([
      PaymentOrder.find(filter)
        .populate('userId', 'name phoneNumber registerAs businessName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      PaymentOrder.countDocuments(filter),
    ]);

    res.status(200).json({ orders, total, page: pageNum, limit: limitNum });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const listMembershipPaymentEvents = async (req, res) => {
  try {
    const { paymentOrderId, userId, limit = 50 } = req.query;
    if (!paymentOrderId && !userId) {
      return res.status(400).json({ message: 'paymentOrderId or userId is required' });
    }
    const filter = {};
    if (paymentOrderId) filter.paymentOrderId = paymentOrderId;
    if (userId) filter.userId = userId;

    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const events = await PaymentEvent.find(filter)
      .sort({ createdAt: -1 })
      .limit(limitNum)
      .lean();

    res.status(200).json({ events });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};