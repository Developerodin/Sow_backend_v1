import axios from 'axios';
import B2BUser from '../models/b2bUser.modal.js';
import B2BAppNotification from '../models/b2bAppNotification.model.js';
import Mandi from '../models/Mandi.model.js';

export const sendPushNotification = async (token, title, body, data) => {
  if (!token) return null;

  const payload = {
    to: token,
    sound: 'default',
    title,
    body,
    data: data || {},
  };

  try {
    const response = await axios.post('https://exp.host/--/api/v2/push/send', payload, {
      headers: {
        'Content-Type': 'application/json',
      },
    });

    console.log('Notification sent successfully:', response.data);
    return response.data;
  } catch (error) {
    console.error('Error sending notification:', error.response ? error.response.data : error.message);
    return null;
  }
};

/**
 * Dual-write helper: persist in-app notification and optionally send Expo push.
 */
export const notifyUser = async ({
  userId,
  title,
  body,
  type = 'system',
  data = {},
  sendPush = true,
}) => {
  const notification = await B2BAppNotification.create({
    userId,
    title,
    body,
    type,
    data,
    isRead: false,
  });

  let pushSent = false;
  if (sendPush) {
    try {
      const user = await B2BUser.findById(userId);
      if (user?.notificationToken) {
        await sendPushNotification(user.notificationToken, title, body, {
          ...data,
          type,
          notificationId: String(notification._id),
        });
        pushSent = true;
      }
    } catch (error) {
      console.error('Error sending push with notifyUser:', error.message);
    }
  }

  return { notification, pushSent };
};

export const notifyUsers = async (userIds, { title, body, type = 'system', data = {}, sendPush = true }) => {
  const uniqueIds = [...new Set((userIds || []).map((id) => String(id)))];
  const results = [];
  for (const userId of uniqueIds) {
    // eslint-disable-next-line no-await-in-loop
    results.push(await notifyUser({ userId, title, body, type, data, sendPush }));
  }
  return results;
};

export const sendNotificationByUserId = async (userId, title, body, data) => {
  try {
    await notifyUser({
      userId,
      title,
      body,
      type: (data && data.type) || 'system',
      data: data || {},
      sendPush: true,
    });
  } catch (error) {
    console.error('Error sending notification by user ID:', error.message);
  }
};

export const sendNotificationToAllUsers = async (title, body, data) => {
  try {
    const users = await B2BUser.find({
      notificationToken: { $exists: true, $nin: [null, ''] },
    });
    for (const user of users) {
      // eslint-disable-next-line no-await-in-loop
      await notifyUser({
        userId: user._id,
        title,
        body,
        type: (data && data.type) || 'system',
        data: data || {},
        sendPush: true,
      });
    }
    console.log('Notifications sent to all users successfully');
  } catch (error) {
    console.error('Error sending notifications to all users:', error.message);
  }
};

/**
 * Notify users who favorited or subscribed to the given mandi IDs.
 * Falls back to all users when targetedRatePush is disabled by caller.
 */
export const notifyMandiRatesUpdatedForMandis = async (mandiIds = []) => {
  const ids = [...new Set((mandiIds || []).map((id) => String(id)).filter(Boolean))];

  if (ids.length === 0) {
    await notifyMandiRatesUpdated();
    return;
  }

  const users = await B2BUser.find({
    $or: [
      { favoriteMandis: { $in: ids } },
      { notificationFormMandiList: { $in: ids } },
    ],
  }).select('_id favoriteMandis notificationFormMandiList notificationToken');

  let mandiNames = [];
  try {
    const mandis = await Mandi.find({ _id: { $in: ids } }).select('mandiname city');
    mandiNames = mandis.map((m) => m.mandiname || m.city).filter(Boolean);
  } catch (e) {
    // ignore name lookup failures
  }

  const title = 'New Rates available';
  const body =
    mandiNames.length > 0
      ? `Rates updated for ${mandiNames.slice(0, 3).join(', ')}${mandiNames.length > 3 ? '…' : ''}.`
      : 'Check out the latest rates for your favourite mandis.';

  for (const user of users) {
    // eslint-disable-next-line no-await-in-loop
    await notifyUser({
      userId: user._id,
      title,
      body,
      type: 'mandi_rate_update',
      data: {
        type: 'mandiRatesUpdate',
        mandiIds: ids,
      },
      sendPush: true,
    });
  }
};

/**
 * Single source of truth for the "mandi rates updated" push that goes to all app
 * users after rates are saved. Shared by every upload method (Excel upload and
 * AI parser) so the notification title/body/data stay identical regardless of how
 * the rates were uploaded. Call this ONLY after a successful DB persist.
 */
export const notifyMandiRatesUpdated = async () => {
  await sendNotificationToAllUsers('New Rates available', 'Check out the latest mandi rates.', {
    type: 'mandiRatesUpdate',
  });
};
