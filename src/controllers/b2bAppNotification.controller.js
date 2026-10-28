import B2BAppNotification from '../models/b2bAppNotification.model.js';
import { notifyUser } from './pushNotifications.controller.js';

export const createAppNotification = async (req, res) => {
  try {
    const { userId, title, body, type, data, sendPush = true } = req.body;

    if (!userId || !title || !body) {
      return res.status(400).json({ message: 'userId, title, and body are required.' });
    }

    const result = await notifyUser({
      userId,
      title,
      body,
      type: type || 'system',
      data: data || {},
      sendPush,
    });

    res.status(201).json({
      message: 'App notification created successfully.',
      notification: result.notification,
      pushSent: result.pushSent,
    });
  } catch (error) {
    console.error('Error creating app notification:', error);
    res.status(500).json({ message: 'Server error.', error: error.message });
  }
};

export const getAppNotificationsForUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const { type, unreadOnly } = req.query;

    const filter = { userId };
    if (type) filter.type = type;
    if (unreadOnly === 'true') filter.isRead = false;

    const notifications = await B2BAppNotification.find(filter).sort({ createdAt: -1 }).limit(100);

    res.status(200).json(notifications);
  } catch (error) {
    console.error('Error fetching app notifications:', error);
    res.status(500).json({ message: 'Server error.' });
  }
};

export const getUnreadAppNotificationsCount = async (req, res) => {
  try {
    const { userId } = req.params;
    const unreadCount = await B2BAppNotification.countDocuments({ userId, isRead: false });
    res.status(200).json({ unreadCount });
  } catch (error) {
    console.error('Error fetching unread app notification count:', error);
    res.status(500).json({ message: 'Server error.' });
  }
};

export const markAppNotificationAsRead = async (req, res) => {
  try {
    const { notificationId } = req.body;
    if (!notificationId) {
      return res.status(400).json({ message: 'notificationId is required.' });
    }

    const notification = await B2BAppNotification.findByIdAndUpdate(
      notificationId,
      { isRead: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    res.status(200).json({ message: 'Notification marked as read.', notification });
  } catch (error) {
    console.error('Error marking app notification as read:', error);
    res.status(500).json({ message: 'Server error.' });
  }
};

export const markAllAppNotificationsAsRead = async (req, res) => {
  try {
    const { userId } = req.params;
    await B2BAppNotification.updateMany({ userId, isRead: false }, { $set: { isRead: true } });
    res.status(200).json({ message: 'All notifications marked as read.' });
  } catch (error) {
    console.error('Error marking all app notifications as read:', error);
    res.status(500).json({ message: 'Server error.' });
  }
};

export const deleteAppNotification = async (req, res) => {
  try {
    const { notificationId } = req.params;
    await B2BAppNotification.findByIdAndDelete(notificationId);
    res.status(200).json({ message: 'Notification deleted successfully.' });
  } catch (error) {
    console.error('Error deleting app notification:', error);
    res.status(500).json({ message: 'Server error.' });
  }
};
