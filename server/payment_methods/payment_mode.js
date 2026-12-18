// A payment method from the master list (Payments → Manage Payment Method) decides the order's
// payment mode: card / UPI / net banking / wallet are paid online; cash, cheque, bank transfer,
// manual and any other method the super admin adds count as offline.

export const ONLINE_METHOD_SLUGS = ['card', 'upi', 'netbanking', 'wallet', 'razorpay'];

/** 'online' or 'offline' for a payment method slug. */
export const modeForMethod = (slug) => (ONLINE_METHOD_SLUGS.includes(String(slug || '').toLowerCase()) ? 'online' : 'offline');
