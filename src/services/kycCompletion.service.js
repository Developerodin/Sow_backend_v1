/**
 * Shared KYC completion rules (app Home modal + GET b2bUser/kyc/:userId).
 */
export const evaluateKycCompletion = (kycDetails) => {
  if (!kycDetails) {
    return {
      status: 'missing',
      severity: 'error',
      title: 'KYC Required',
      message: 'Please complete your KYC to unlock trading features.',
      isComplete: false,
    };
  }

  const recordStatus = String(kycDetails.status || '')
    .trim()
    .toLowerCase();

  if (recordStatus === 'approved') {
    return {
      status: 'approved',
      severity: 'success',
      title: 'KYC Approved',
      message: 'Your KYC is verified.',
      isComplete: true,
    };
  }

  if (recordStatus === 'rejected') {
    return {
      status: 'rejected',
      severity: 'error',
      title: 'KYC Verification Incomplete',
      message: kycDetails.remarks || 'Your KYC was rejected. Please update and resubmit.',
      isComplete: false,
    };
  }

  const hasPan = !!(kycDetails.panNumber || kycDetails.panImage);
  const hasAadhar = !!(kycDetails.aadharFrontImage || kycDetails.aadharBackImage);
  const hasGst = !!(kycDetails.gstinNumber || kycDetails.gstinImage);
  const hasOwner = Array.isArray(kycDetails.OwnerImage) && kycDetails.OwnerImage.length > 0;

  if (!hasPan || !hasAadhar) {
    return {
      status: 'incomplete',
      severity: 'error',
      title: 'KYC Incomplete',
      message: 'Some required KYC documents are missing. Please finish your KYC.',
      isComplete: false,
      missing: {
        pan: !hasPan,
        aadhar: !hasAadhar,
        gstin: !hasGst,
        ownerImage: !hasOwner,
      },
    };
  }

  return {
    status: kycDetails.status || 'pending',
    severity: 'warning',
    title: 'KYC Under Review',
    message: 'Your KYC is under review. We will notify you once verified.',
    isComplete: false,
  };
};

export const isKycRecordApproved = (kycDetails) =>
  evaluateKycCompletion(kycDetails).isComplete === true;