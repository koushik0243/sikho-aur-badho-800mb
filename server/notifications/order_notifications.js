import mongoose from 'mongoose';
import User from '../users/user.model.js';
import Organization from '../organizations/organization.model.js';
import { notify, superAdminRecipients, storeOwnerRecipients } from './notification.service.js';
import { layoutEmail, orderItemsTable, escapeHtml, rupees } from './email_templates.js';
import { paymentErrorText } from '../orders/checkout_outcome.js';

// Bell (and email) notifications about course orders. Every function here never throws:
// order code calls them without waiting (`void notifyOrderPaid(order)`).

const { ObjectId } = mongoose.Types;

export const superAdminOrderLink = (orderId) => `/superadmin/payments/orders/view/${orderId}`;
export const storeOwnerOrderLink = (orderId) => `/storeowner/orders/${orderId}`;

const orderLabel = (order) => order?.order_no || `#${String(order?._id || '').slice(-6).toUpperCase()}`;
const courseSummary = (order) => {
    const items = order?.items || [];
    const first = items[0]?.title || 'courses';
    return items.length > 1 ? `${first} + ${items.length - 1} more` : first;
};

async function orgName(orgId) {
    if (!orgId || !ObjectId.isValid(String(orgId))) return 'An organization';
    const org = await Organization.findById(String(orgId)).select('org_name').lean();
    return org?.org_name || 'An organization';
}

/** The store owner who placed the order; for an order placed by a super admin, the organization's owner. */
async function orderStoreOwners(order) {
    const placedBy = order?.created_by;
    if (placedBy?.user_type === 'organization' && placedBy.user_id) {
        const user = await User.findOne({ _id: placedBy.user_id, status: 'active', deletedAt: null }).select('_id name email').lean();
        if (user) return [user];
    }
    return storeOwnerRecipients(order?.organizer_id);
}

/** Email goes to the order's billing contact, else the store owner(s). */
const billingEmails = (order, owners) => (order?.billing?.email ? [order.billing.email] : owners.map(o => o.email));

const safely = (label, fn) => async (order, ...rest) => {
    try {
        if (!order?._id) return;
        await fn(order, ...rest);
    } catch (err) {
        console.error(`[notify] ${label} for order ${order?._id}:`, err.message);
    }
};

/** A store owner's checkout is waiting for payment → super admins. */
export const notifyOrderPlaced = safely('order placed', async (order) => {
    const [admins, org] = await Promise.all([superAdminRecipients(), orgName(order.organizer_id)]);
    await notify({
        userIds: admins.map(a => a._id),
        type: 'order_placed',
        title: `New order ${orderLabel(order)} — pending payment`,
        message: `${org} placed an order for ${courseSummary(order)} (${rupees(order.credit_amount)}). Payment is pending.`,
        link: superAdminOrderLink(order._id),
        dedupeKey: `order-placed:${order._id}`,
    });
});

/** The order was paid and carried out → super admins + the store owner (with an email). */
export const notifyOrderPaid = safely('order paid', async (order) => {
    const [admins, owners, org] = await Promise.all([superAdminRecipients(), orderStoreOwners(order), orgName(order.organizer_id)]);
    const label = orderLabel(order);
    const amount = rupees(order.credit_amount);
    await notify({
        userIds: admins.map(a => a._id),
        type: 'order_paid',
        title: `Order ${label} paid`,
        message: `${org} paid ${amount} for ${courseSummary(order)}.`,
        link: superAdminOrderLink(order._id),
        dedupeKey: `order-paid:${order._id}`,
    });
    const html = layoutEmail({
        heading: 'Payment received — thank you!',
        greetingName: order.billing?.name || owners[0]?.name,
        bodyHtml: `<p style="margin:0 0 16px;">We received your payment of <strong>${escapeHtml(amount)}</strong> for order <strong>${escapeHtml(label)}</strong>. The learners are now available to assign.</p>
            ${orderItemsTable(order.items)}
            <p style="margin:0 0 16px;">Total paid: <strong>${escapeHtml(amount)}</strong>${order.invoice_no ? ` · Invoice ${escapeHtml(order.invoice_no)}` : ''}</p>`,
        cta: { label: 'View order', path: storeOwnerOrderLink(order._id) },
    });
    await notify({
        userIds: owners.map(o => o._id),
        type: 'order_paid',
        title: `Payment received for order ${label}`,
        message: `Your payment of ${amount} for ${courseSummary(order)} was successful. The learners are ready to assign.`,
        link: storeOwnerOrderLink(order._id),
        dedupeKey: `order-paid:${order._id}`,
        email: { to: billingEmails(order, owners), subject: `Payment received — order ${label}`, html },
    });
});

/** The payment failed → the store owner (email unless `email: false`). */
export const notifyOrderFailed = safely('order failed', async (order, { email = true } = {}) => {
    const owners = await orderStoreOwners(order);
    const label = orderLabel(order);
    const amount = rupees(order.credit_amount);
    // Razorpay's reason, e.g. "Payment was unsuccessful due to a temporary issue (BAD_REQUEST_ERROR)".
    const why = paymentErrorText(order.payment_error);
    const html = email ? layoutEmail({
        heading: 'Your payment did not go through',
        greetingName: order.billing?.name || owners[0]?.name,
        bodyHtml: `<p style="margin:0 0 16px;">The payment of <strong>${escapeHtml(amount)}</strong> for order <strong>${escapeHtml(label)}</strong> failed, so nothing was charged for it and no learners were added.</p>
            ${why ? `<p style="margin:0 0 16px;">Reason given by the payment gateway: ${escapeHtml(why)}</p>` : ''}
            ${orderItemsTable(order.items)}
            <p style="margin:0 0 16px;">You can place the order again from your cart. If money was deducted, please contact support with the order number.</p>`,
        cta: { label: 'View order', path: storeOwnerOrderLink(order._id) },
    }) : null;
    await notify({
        userIds: owners.map(o => o._id),
        type: 'order_failed',
        title: `Payment failed for order ${label}`,
        message: `The payment of ${amount} for ${courseSummary(order)} failed${why ? ` — ${why}` : ''}. You can try again from your cart.`,
        link: storeOwnerOrderLink(order._id),
        dedupeKey: `order-failed:${order._id}`,
        email: html ? { to: billingEmails(order, owners), subject: `Payment failed — order ${label}`, html } : null,
    });
});

/** The checkout was closed or left unfinished → the store owner (bell only). */
export const notifyOrderCanceled = safely('order canceled', async (order) => {
    const owners = await orderStoreOwners(order);
    await notify({
        userIds: owners.map(o => o._id),
        type: 'order_canceled',
        title: `Order ${orderLabel(order)} canceled`,
        message: `The payment for ${courseSummary(order)} was not completed, so the order was canceled.`,
        link: storeOwnerOrderLink(order._id),
        dedupeKey: `order-canceled:${order._id}`,
    });
});
