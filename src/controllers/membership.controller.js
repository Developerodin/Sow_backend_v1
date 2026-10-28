import crypto from 'crypto';
import axios from 'axios';
import Plan from '../models/Plans.Model.js';
import PaymentOrder from '../models/PaymentOrder.model.js';
import B2BUser from '../models/b2bUser.modal.js';
import { getOrCreateAppConfig } from '../services/appConfig.service.js';
import { ensureMembershipTrial, buildTrialMembership } from '../services/b2bUser.service.js';
import { notifyUser } from './pushNotifications.controller.js';

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';

const razorpayAuthHeader = () => {
  const token = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
  return `Basic ${token}`;
};

const getActiveYearlyPlan = async (planId) => {
  if (planId) {
    const plan = await Plan.findById(planId);
    if (plan && plan.active !== false) return plan;
  }
  let plan = await Plan.findOne({ active: true, billingPeriod: 'yearly' }).sort({ createdAt: -1 });
  if (!plan) {
    const config = await getOrCreateAppConfig();
    plan = await Plan.create({
      name: 'Yearly Membership',
      price: String((config.yearlyMembershipAmountInPaise || 230000) / 100),
      amountInPaise: config.yearlyMembershipAmountInPaise || 230000,
      gstInclusive: true,
      billingPeriod: 'yearly',
      trialDays: config.defaultTrialDays || 30,
      currency: 'INR',
      active: true,
      features: 'Full access to live rates, enquiry, and orders',
      priceType: 'yearly',
    });
  }
  return plan;
};

const resolveMembershipAccess = (membership, enforcement) => {
  if (!enforcement) {
    return { hasAccess: true, reason: 'enforcement_off' };
  }
  if (!membership || !membership.status) {
    return { hasAccess: false, reason: 'no_membership' };
  }
  const now = new Date();
  if (membership.status === 'trial' && membership.trialEndsAt && membership.trialEndsAt > now) {
    return { hasAccess: true, reason: 'trial' };
  }
  if (membership.status === 'active' && membership.currentPeriodEnd && membership.currentPeriodEnd > now) {
    return { hasAccess: true, reason: 'active' };
  }
  return { hasAccess: false, reason: 'expired' };
};

const activateMembershipFromPayment = async ({ userId, plan, paymentId, orderDoc }) => {
  const user = await B2BUser.findById(userId);
  if (!user) throw new Error('User not found');

  const now = new Date();
  const base =
    user.membership?.currentPeriodEnd && user.membership.currentPeriodEnd > now
      ? new Date(user.membership.currentPeriodEnd)
      : now;
  const periodEnd = new Date(base);
  periodEnd.setFullYear(periodEnd.getFullYear() + 1);

  user.membership = {
    ...(user.membership?.toObject?.() || user.membership || {}),
    status: 'active',
    planId: plan?._id || user.membership?.planId,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    trialStartsAt: user.membership?.trialStartsAt,
    trialEndsAt: user.membership?.trialEndsAt,
  };
  await user.save();

  if (orderDoc) {
    orderDoc.status = 'paid';
    if (paymentId) orderDoc.razorpayPaymentId = paymentId;
    await orderDoc.save();
  }

  await notifyUser({
    userId,
    title: 'Membership activated',
    body: 'Your yearly Scrap on Wheels membership is now active.',
    type: 'membership',
    data: { type: 'membership_activated', periodEnd },
  });

  return user.membership;
};

export const getMembershipStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    let user = await B2BUser.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user = await ensureMembershipTrial(user);
    const config = await getOrCreateAppConfig();
    const access = resolveMembershipAccess(user.membership, config.membershipEnforcement);

    // Auto-expire stale trial/active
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

    const plan = await getActiveYearlyPlan(user.membership?.planId);

    res.status(200).json({
      membership: user.membership,
      hasAccess: resolveMembershipAccess(user.membership, config.membershipEnforcement).hasAccess,
      accessReason: access.reason,
      membershipEnforcement: config.membershipEnforcement,
      plan: {
        id: plan._id,
        name: plan.name,
        amountInPaise: plan.amountInPaise || config.yearlyMembershipAmountInPaise || 230000,
        gstInclusive: plan.gstInclusive !== false,
        billingPeriod: plan.billingPeriod || 'yearly',
        trialDays: plan.trialDays || config.defaultTrialDays || 30,
        currency: plan.currency || 'INR',
        features: plan.features,
      },
      razorpayKeyId: RAZORPAY_KEY_ID || null,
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

    const existing = await PaymentOrder.findOne({ idempotencyKey });
    if (existing) {
      return res.status(200).json({
        message: 'Existing order returned (idempotent)',
        order: existing,
        razorpayKeyId: RAZORPAY_KEY_ID || null,
      });
    }

    const user = await B2BUser.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const plan = await getActiveYearlyPlan(planId);
    const config = await getOrCreateAppConfig();
    const amount = plan.amountInPaise || config.yearlyMembershipAmountInPaise || 230000;
    const receipt = `sow_${String(userId).slice(-6)}_${Date.now()}`.slice(0, 40);

    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      // Dev/fallback order without live Razorpay (still idempotent DB row)
      const fakeOrderId = `order_local_${Date.now()}`;
      const orderDoc = await PaymentOrder.create({
        userId,
        planId: plan._id,
        razorpayOrderId: fakeOrderId,
        amount,
        currency: 'INR',
        receipt,
        status: 'created',
        idempotencyKey,
      });
      return res.status(201).json({
        message: 'Order created (Razorpay keys not configured — local order)',
        order: orderDoc,
        razorpayKeyId: null,
        localOnly: true,
      });
    }

    const rpResponse = await axios.post(
      'https://api.razorpay.com/v1/orders',
      {
        amount,
        currency: 'INR',
        receipt,
        notes: { userId: String(userId), planId: String(plan._id) },
      },
      {
        headers: {
          Authorization: razorpayAuthHeader(),
          'Content-Type': 'application/json',
        },
      }
    );

    const orderDoc = await PaymentOrder.create({
      userId,
      planId: plan._id,
      razorpayOrderId: rpResponse.data.id,
      amount,
      currency: 'INR',
      receipt,
      status: 'created',
      idempotencyKey,
    });

    res.status(201).json({
      message: 'Order created',
      order: orderDoc,
      razorpayOrder: rpResponse.data,
      razorpayKeyId: RAZORPAY_KEY_ID,
    });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await PaymentOrder.findOne({
        $or: [{ idempotencyKey: req.body.idempotencyKey }, { razorpayOrderId: error.keyValue?.razorpayOrderId }],
      });
      if (existing) {
        return res.status(200).json({
          message: 'Existing order returned (idempotent)',
          order: existing,
          razorpayKeyId: RAZORPAY_KEY_ID || null,
        });
      }
    }
    console.error('createMembershipOrder error:', error.response?.data || error.message);
    res.status(500).json({ message: error.message, details: error.response?.data });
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

    // Idempotent: already paid with this payment id
    const byPayment = await PaymentOrder.findOne({ razorpayPaymentId });
    if (byPayment && byPayment.status === 'paid') {
      const user = await B2BUser.findById(userId);
      return res.status(200).json({
        message: 'Payment already verified',
        membership: user?.membership,
        order: byPayment,
      });
    }

    const orderDoc = await PaymentOrder.findOne({ razorpayOrderId, userId });
    if (!orderDoc) {
      return res.status(404).json({ message: 'Payment order not found' });
    }

    if (orderDoc.status === 'paid') {
      const user = await B2BUser.findById(userId);
      return res.status(200).json({
        message: 'Order already paid',
        membership: user?.membership,
        order: orderDoc,
      });
    }

    if (RAZORPAY_KEY_SECRET && razorpaySignature) {
      const expected = crypto
        .createHmac('sha256', RAZORPAY_KEY_SECRET)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
      if (expected !== razorpaySignature) {
        return res.status(400).json({ message: 'Invalid payment signature' });
      }
      orderDoc.razorpaySignature = razorpaySignature;
    }

    const plan = await getActiveYearlyPlan(orderDoc.planId);
    const membership = await activateMembershipFromPayment({
      userId,
      plan,
      paymentId: razorpayPaymentId,
      orderDoc,
    });

    res.status(200).json({ message: 'Payment verified', membership, order: orderDoc });
  } catch (error) {
    console.error('verifyMembershipPayment error:', error);
    res.status(500).json({ message: error.message });
  }
};

export const razorpayWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || JSON.stringify(req.body);

    if (RAZORPAY_WEBHOOK_SECRET && signature) {
      const expected = crypto.createHmac('sha256', RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
      if (expected !== signature) {
        return res.status(400).json({ message: 'Invalid webhook signature' });
      }
    }

    const event = req.body?.event;
    const payload = req.body?.payload?.payment?.entity || req.body?.payload?.order?.entity;

    if (event === 'payment.captured' && payload) {
      const paymentId = payload.id;
      const orderId = payload.order_id;

      const existingPaid = await PaymentOrder.findOne({ razorpayPaymentId: paymentId, status: 'paid' });
      if (existingPaid) {
        return res.status(200).json({ message: 'Already processed' });
      }

      const orderDoc = await PaymentOrder.findOne({ razorpayOrderId: orderId });
      if (!orderDoc) {
        return res.status(404).json({ message: 'Order not found' });
      }

      if (orderDoc.status !== 'paid') {
        orderDoc.webhookPayload = req.body;
        const plan = await getActiveYearlyPlan(orderDoc.planId);
        await activateMembershipFromPayment({
          userId: orderDoc.userId,
          plan,
          paymentId,
          orderDoc,
        });
      }
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error('razorpayWebhook error:', error);
    res.status(500).json({ message: error.message });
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
