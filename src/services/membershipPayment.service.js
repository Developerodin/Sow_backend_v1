import crypto from 'crypto';
import axios from 'axios';
import mongoose from 'mongoose';
import config from '../config/config.js';
import Plan from '../models/Plans.Model.js';
import PaymentOrder from '../models/PaymentOrder.model.js';
import PaymentEvent from '../models/PaymentEvent.model.js';
import B2BUser from '../models/b2bUser.modal.js';
import { getOrCreateAppConfig } from './appConfig.service.js';
import { isUserKycApproved } from './b2bUser.service.js';
import { notifyUser } from '../controllers/pushNotifications.controller.js';

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
const ALLOW_LOCAL_MEMBERSHIP_PAYMENT =
  process.env.ALLOW_LOCAL_MEMBERSHIP_PAYMENT === 'true' || config.env !== 'production';

const razorpayAuthHeader = () => {
  const token = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
  return `Basic ${token}`;
};

export const getRazorpayKeyId = () => RAZORPAY_KEY_ID || null;

export const resolveMembershipAccess = (membership, enforcement) => {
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

export const getActiveYearlyPlan = async (planId) => {
  if (planId) {
    const plan = await Plan.findById(planId);
    if (plan && plan.active !== false) return plan;
  }
  let plan = await Plan.findOne({ active: true, billingPeriod: 'yearly' }).sort({ createdAt: -1 });
  if (!plan) {
    const appConfig = await getOrCreateAppConfig();
    plan = await Plan.create({
      name: 'Yearly Membership',
      price: String((appConfig.yearlyMembershipAmountInPaise || 230000) / 100),
      amountInPaise: appConfig.yearlyMembershipAmountInPaise || 230000,
      gstInclusive: true,
      billingPeriod: 'yearly',
      trialDays: appConfig.defaultTrialDays || 30,
      currency: 'INR',
      active: true,
      features: 'Full access to live rates, enquiry, and orders',
      priceType: 'yearly',
    });
  }
  return plan;
};

const recordPaymentEvent = async ({ paymentOrderId, userId, type, source, payload }) => {
  try {
    await PaymentEvent.create({
      paymentOrderId,
      userId,
      type,
      source: source || 'system',
      payload,
    });
  } catch (err) {
    console.error('recordPaymentEvent error:', err.message);
  }
};

const extendMembershipOneYear = (user, plan, orderDoc) => {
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
    lastPaymentOrderId: orderDoc?._id,
    lastRazorpayPaymentId: orderDoc?.razorpayPaymentId,
  };
  user.markModified('membership');
  return periodEnd;
};

const isReplicaSetTxnError = (err) => {
  const msg = String(err?.message || '');
  return msg.includes('replica set') || msg.includes('Transaction numbers');
};

const finalizeActivationSideEffects = async (result, { userId, razorpayOrderId, razorpayPaymentId, source }) => {
  if (!result || result.alreadyPaid) return result;

  await recordPaymentEvent({
    paymentOrderId: result.order._id,
    userId,
    type: 'activation',
    source,
    payload: { razorpayOrderId, razorpayPaymentId },
  });

  try {
    await notifyUser({
      userId,
      title: 'Membership activated',
      body: 'Your yearly Scrap on Wheels membership is now active.',
      type: 'membership',
      data: { type: 'membership_activated', periodEnd: result.periodEnd },
    });
  } catch (notifyErr) {
    console.error('notifyUser after activation:', notifyErr.message);
  }

  return result;
};

const applyPaidActivation = async ({ userId, razorpayOrderId, razorpayPaymentId, razorpaySignature, session }) => {
  const queryOpts = session ? { new: true, session } : { new: true };

  const orderDoc = await PaymentOrder.findOneAndUpdate(
    {
      razorpayOrderId,
      userId,
      status: 'created',
    },
    {
      $set: {
        status: 'paid',
        razorpayPaymentId,
        paidAt: new Date(),
        activationApplied: true,
        ...(razorpaySignature ? { razorpaySignature } : {}),
      },
    },
    queryOpts
  );

  if (!orderDoc) {
    const findExisting = PaymentOrder.findOne({ razorpayOrderId, userId });
    const existing = session ? await findExisting.session(session) : await findExisting;
    if (existing?.status === 'paid') {
      const userQ = B2BUser.findById(userId);
      const user = session ? await userQ.session(session) : await userQ;
      return { alreadyPaid: true, membership: user?.membership, order: existing };
    }
    throw new Error('Payment order not eligible for activation');
  }

  const userQ = B2BUser.findById(userId);
  const user = session ? await userQ.session(session) : await userQ;
  if (!user) {
    throw new Error('User not found');
  }

  const plan = await getActiveYearlyPlan(orderDoc.planId);
  const periodEnd = extendMembershipOneYear(user, plan, orderDoc);
  await user.save(session ? { session } : undefined);

  return {
    alreadyPaid: false,
    membership: user.membership,
    order: orderDoc,
    periodEnd,
    userId,
    source: 'verify',
  };
};

/**
 * Idempotent paid activation: conditional created -> paid, then membership in one transaction.
 */
export const commitPaidMembership = async ({
  userId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
  source = 'verify',
}) => {
  if (!userId || !razorpayOrderId || !razorpayPaymentId) {
    throw new Error('userId, razorpayOrderId, and razorpayPaymentId are required');
  }

  const existingPaidByPayment = await PaymentOrder.findOne({
    razorpayPaymentId,
    status: 'paid',
  });
  if (existingPaidByPayment) {
    const user = await B2BUser.findById(userId);
    return {
      alreadyPaid: true,
      membership: user?.membership,
      order: existingPaidByPayment,
    };
  }

  const runActivation = async (session) => {
    const result = await applyPaidActivation({
      userId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      session,
    });
    if (result && !result.alreadyPaid) {
      result.source = source;
    }
    return result;
  };

  let result;

  const session = await mongoose.startSession();
  try {
    try {
      await session.withTransaction(async () => {
        result = await runActivation(session);
      });
    } catch (txnErr) {
      if (isReplicaSetTxnError(txnErr)) {
        console.warn('Mongo transaction unavailable; using sequential activation');
        result = await runActivation(null);
      } else {
        throw txnErr;
      }
    }

    if (!result) {
      throw new Error('Activation did not complete');
    }

    return finalizeActivationSideEffects(result, {
      userId,
      razorpayOrderId,
      razorpayPaymentId,
      source,
    });
  } finally {
    session.endSession();
  }
};

export const verifyPaymentSignature = (razorpayOrderId, razorpayPaymentId, razorpaySignature) => {
  const keySecret = process.env.RAZORPAY_KEY_SECRET || RAZORPAY_KEY_SECRET || '';
  if (!keySecret) {
    return { valid: true, skipped: true };
  }
  if (!razorpaySignature) {
    return { valid: false, reason: 'Missing payment signature' };
  }
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  if (expected !== razorpaySignature) {
    return { valid: false, reason: 'Invalid payment signature' };
  }
  return { valid: true };
};

const isLocalPaymentId = (paymentId) =>
  String(paymentId || '').startsWith('pay_local_') || String(paymentId || '').startsWith('order_local_');

export const verifyAndCommitPayment = async ({
  userId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
}) => {
  if (isLocalPaymentId(razorpayPaymentId) || isLocalPaymentId(razorpayOrderId)) {
    if (!ALLOW_LOCAL_MEMBERSHIP_PAYMENT) {
      throw new Error('Local payment verification is disabled in this environment');
    }
  } else {
    const sig = verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (!sig.valid) {
      const err = new Error(sig.reason || 'Invalid payment signature');
      err.statusCode = 400;
      throw err;
    }
  }

  const orderDoc = await PaymentOrder.findOne({ razorpayOrderId, userId });
  if (!orderDoc) {
    const err = new Error('Payment order not found for this user');
    err.statusCode = 404;
    throw err;
  }

  await recordPaymentEvent({
    paymentOrderId: orderDoc._id,
    userId,
    type: 'verify_attempt',
    source: 'verify',
    payload: { razorpayOrderId, razorpayPaymentId },
  });

  return commitPaidMembership({
    userId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    source: 'verify',
  });
};

export const createOrderForUser = async ({ userId, planId, idempotencyKey }) => {
  const existing = await PaymentOrder.findOne({ idempotencyKey });
  if (existing) {
    return { existing: true, order: existing, razorpayKeyId: getRazorpayKeyId() };
  }

  const user = await B2BUser.findById(userId);
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  const kycApproved = await isUserKycApproved(user);
  if (!kycApproved) {
    const err = new Error('Complete KYC verification before purchasing membership');
    err.statusCode = 403;
    throw err;
  }

  const plan = await getActiveYearlyPlan(planId);
  const appConfig = await getOrCreateAppConfig();
  const amount = plan.amountInPaise || appConfig.yearlyMembershipAmountInPaise || 230000;
  const receipt = `sow_${String(userId).slice(-6)}_${Date.now()}`.slice(0, 40);

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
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
    return {
      existing: false,
      order: orderDoc,
      razorpayKeyId: null,
      localOnly: true,
    };
  }

  let rpResponse;
  try {
    rpResponse = await axios.post(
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
  } catch (apiErr) {
    console.error('Razorpay create order failed:', apiErr.response?.data || apiErr.message);
    throw apiErr;
  }

  try {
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
    return {
      existing: false,
      order: orderDoc,
      razorpayOrder: rpResponse.data,
      razorpayKeyId: RAZORPAY_KEY_ID,
    };
  } catch (dbErr) {
    if (dbErr.code === 11000) {
      const dup = await PaymentOrder.findOne({
        $or: [{ idempotencyKey }, { razorpayOrderId: rpResponse.data.id }],
      });
      if (dup) {
        return { existing: true, order: dup, razorpayKeyId: getRazorpayKeyId() };
      }
    }
    await recordPaymentEvent({
      userId,
      type: 'orphan_razorpay_order',
      source: 'system',
      payload: {
        razorpayOrderId: rpResponse.data.id,
        userId: String(userId),
        error: dbErr.message,
      },
    });
    throw dbErr;
  }
};

export const markOrderFailed = async ({ razorpayOrderId, reason, webhookPayload }) => {
  const orderDoc = await PaymentOrder.findOneAndUpdate(
    { razorpayOrderId, status: 'created' },
    {
      $set: {
        status: 'failed',
        failedAt: new Date(),
        failureReason: reason || 'payment_failed',
        lastWebhookEvent: 'payment.failed',
        ...(webhookPayload ? { webhookPayload } : {}),
      },
    },
    { new: true }
  );
  if (orderDoc) {
    await recordPaymentEvent({
      paymentOrderId: orderDoc._id,
      userId: orderDoc.userId,
      type: 'failed',
      source: 'webhook',
      payload: { razorpayOrderId, reason },
    });
  }
  return orderDoc;
};

export const markOrderRefunded = async ({
  razorpayPaymentId,
  refundId,
  webhookPayload,
  eventName,
}) => {
  const orderDoc = await PaymentOrder.findOneAndUpdate(
    { razorpayPaymentId },
    {
      $set: {
        status: 'refunded',
        refundedAt: new Date(),
        ...(refundId ? { refundId } : {}),
        lastWebhookEvent: eventName || 'refund',
        ...(webhookPayload ? { webhookPayload } : {}),
      },
    },
    { new: true }
  );
  if (orderDoc) {
    await recordPaymentEvent({
      paymentOrderId: orderDoc._id,
      userId: orderDoc.userId,
      type: 'refunded',
      source: 'webhook',
      payload: { razorpayPaymentId, refundId, eventName },
    });
  }
  return orderDoc;
};

export const handleRazorpayWebhook = async (reqBody, rawBody, signatureHeader) => {
  const hmacBody = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');

  if (RAZORPAY_WEBHOOK_SECRET && signatureHeader) {
    const expected = crypto.createHmac('sha256', RAZORPAY_WEBHOOK_SECRET).update(hmacBody).digest('hex');
    if (expected !== signatureHeader) {
      const err = new Error('Invalid webhook signature');
      err.statusCode = 400;
      throw err;
    }
  } else if (RAZORPAY_WEBHOOK_SECRET && config.env === 'production') {
    const err = new Error('Missing webhook signature');
    err.statusCode = 400;
    throw err;
  }

  const event = reqBody?.event;
  const paymentEntity = reqBody?.payload?.payment?.entity;
  const refundEntity = reqBody?.payload?.refund?.entity;

  await recordPaymentEvent({
    type: 'webhook',
    source: 'webhook',
    payload: { event },
  });

  if (event === 'payment.captured' && paymentEntity) {
    const paymentId = paymentEntity.id;
    const orderId = paymentEntity.order_id;

    const orderDoc = await PaymentOrder.findOne({ razorpayOrderId: orderId });
    if (!orderDoc) {
      console.warn('Webhook payment.captured: unknown order', orderId);
      return { received: true, skipped: 'order_not_found' };
    }

    await commitPaidMembership({
      userId: orderDoc.userId,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      source: 'webhook',
    });
    return { received: true, activated: true };
  }

  if (event === 'payment.failed' && paymentEntity) {
    const orderId = paymentEntity.order_id;
    await markOrderFailed({
      razorpayOrderId: orderId,
      reason: paymentEntity.error_description || paymentEntity.error_reason || 'payment_failed',
      webhookPayload: reqBody,
    });
    return { received: true, markedFailed: true };
  }

  if (
    (event === 'refund.created' || event === 'refund.processed' || event === 'payment.refunded') &&
    (refundEntity || paymentEntity)
  ) {
    const paymentId = refundEntity?.payment_id || paymentEntity?.id;
    const refundId = refundEntity?.id;
    if (paymentId) {
      await markOrderRefunded({
        razorpayPaymentId: paymentId,
        refundId,
        webhookPayload: reqBody,
        eventName: event,
      });
    }
    return { received: true, markedRefunded: true };
  }

  return { received: true };
};