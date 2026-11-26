import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.Model.js';

const getAdminJwtSecret = () =>
  process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET || 'your-secret-key';

/**
 * Protects membership admin routes using the same JWT issued by POST /v1/admin/login.
 * Non-production: open (local dev convenience).
 * Production: requires Authorization: Bearer <admin login token>.
 */
const membershipAdminAuth = async (req, res, next) => {
  if (process.env.NODE_ENV !== 'production') {
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Please log in as admin' });
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, getAdminJwtSecret());
    const adminId = payload.userId || payload.sub;
    if (!adminId) {
      return res.status(401).json({ message: 'Invalid token' });
    }
    const admin = await Admin.findById(adminId).select('_id email username');
    if (!admin) {
      return res.status(401).json({ message: 'Invalid token' });
    }
    req.admin = admin;
    return next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

export default membershipAdminAuth;