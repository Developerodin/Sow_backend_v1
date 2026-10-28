import { getOrCreateAppConfig, updateAppConfig } from '../services/appConfig.service.js';

export const getAppConfig = async (req, res) => {
  try {
    const config = await getOrCreateAppConfig();
    res.status(200).json(config);
  } catch (error) {
    console.error('Error fetching app config:', error);
    res.status(500).json({ message: 'Server error.', error: error.message });
  }
};

export const patchAppConfig = async (req, res) => {
  try {
    const config = await updateAppConfig(req.body || {});
    res.status(200).json(config);
  } catch (error) {
    console.error('Error updating app config:', error);
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || 'Server error.' });
  }
};
