import crypto from 'crypto';
import { verifyPaymentSignature } from '../../src/services/membershipPayment.service.js';

describe('verifyPaymentSignature', () => {
  const originalSecret = process.env.RAZORPAY_KEY_SECRET;

  afterEach(() => {
    process.env.RAZORPAY_KEY_SECRET = originalSecret;
  });

  it('skips validation when secret is not configured', () => {
    process.env.RAZORPAY_KEY_SECRET = '';
    const result = verifyPaymentSignature('order_x', 'pay_y', undefined);
    expect(result.valid).toBe(true);
    expect(result.skipped).toBe(true);
  });

  it('rejects missing signature when secret is set', () => {
    process.env.RAZORPAY_KEY_SECRET = 'test_secret';
    const result = verifyPaymentSignature('order_x', 'pay_y', '');
    expect(result.valid).toBe(false);
  });

  it('accepts valid HMAC signature', () => {
    process.env.RAZORPAY_KEY_SECRET = 'test_secret';
    const orderId = 'order_abc';
    const paymentId = 'pay_def';
    const expected = crypto
      .createHmac('sha256', 'test_secret')
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const result = verifyPaymentSignature(orderId, paymentId, expected);
    expect(result.valid).toBe(true);
  });
});