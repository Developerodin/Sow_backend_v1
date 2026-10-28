import Plan from '../models/Plans.Model.js';

// Create a new plan
export const createPlan = async (req, res) => {
  try {
    const {
      name,
      price,
      features,
      priceType,
      amountInPaise,
      gstInclusive,
      billingPeriod,
      trialDays,
      currency,
      active,
    } = req.body;

    const newPlan = new Plan({
      name,
      price: price != null ? String(price) : amountInPaise != null ? String(amountInPaise / 100) : '2300',
      features,
      priceType: priceType || billingPeriod || 'yearly',
      amountInPaise: amountInPaise != null ? amountInPaise : price != null ? Math.round(Number(price) * 100) : 230000,
      gstInclusive: gstInclusive !== false,
      billingPeriod: billingPeriod || 'yearly',
      trialDays: trialDays != null ? trialDays : 30,
      currency: currency || 'INR',
      active: active !== false,
    });
    const savedPlan = await newPlan.save();
    res.status(201).json(savedPlan);
  } catch (error) {
    res.status(500).json({ error: 'Error creating plan', details: error.message });
  }
};

// Get all plans
export const getPlans = async (req, res) => {
  try {
    const plans = await Plan.find().sort({ createdAt: -1 });
    res.status(200).json(plans);
  } catch (error) {
    res.status(500).json({ error: 'Error fetching plans' });
  }
};

// Update a plan
export const updatePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const allowed = [
      'name',
      'price',
      'features',
      'priceType',
      'amountInPaise',
      'gstInclusive',
      'billingPeriod',
      'trialDays',
      'currency',
      'active',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    if (updates.price != null && updates.amountInPaise == null) {
      updates.amountInPaise = Math.round(Number(updates.price) * 100);
    }
    if (updates.amountInPaise != null && updates.price == null) {
      updates.price = String(updates.amountInPaise / 100);
    }

    const updatedPlan = await Plan.findByIdAndUpdate(id, updates, { new: true });
    if (!updatedPlan) return res.status(404).json({ error: 'Plan not found' });
    res.status(200).json(updatedPlan);
  } catch (error) {
    res.status(500).json({ error: 'Error updating plan', details: error.message });
  }
};

// Delete a plan
export const deletePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedPlan = await Plan.findByIdAndDelete(id);
    res.status(200).json(deletedPlan);
  } catch (error) {
    res.status(500).json({ error: 'Error deleting plan' });
  }
};
