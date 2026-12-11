'use client';

import { Card } from '../PageKit/PageKit';
import { addressRows, orderAddress, sameAsBilling } from '../../../lib/addressDisplay';
import s from './ViewOrder.module.css';

/**
 * Who the order is billed and shipped to. Shipping reads "Same as billing details" when the
 * order has none or it repeats the billing details. Older orders have no billing details:
 * their invoice is billed to the organization's saved details.
 */
export default function OrderAddressCard({ order }) {
  const billing = orderAddress(order.billing);
  const shipping = orderAddress(order.shipping);
  const shipSame = Boolean(billing) && sameAsBilling(billing, shipping);
  return (
    <Card id="order-addresses" title="Billing & shipping">
      <div className={s.addressGrid}>
        <AddressColumn title="Billing details" rows={addressRows(billing)}
          empty="Not entered with this order. The invoice uses your organisation's saved details." />
        <AddressColumn title="Shipping details" rows={shipSame ? [] : addressRows(shipping)}
          empty="Same as billing details" />
      </div>
    </Card>
  );
}

function AddressColumn({ title, rows, empty }) {
  return (
    <section className={s.addressCol} aria-label={title}>
      <h3 className={s.addressTitle}>{title}</h3>
      {rows.length === 0 ? (
        <p className={s.addressEmpty}>{empty}</p>
      ) : (
        <dl className={s.addrList}>
          {rows.map(([label, value]) => (
            <div className={s.addrRow} key={label}>
              <dt className={s.addrLabel}>{label}</dt>
              <dd className={s.addrValue}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
