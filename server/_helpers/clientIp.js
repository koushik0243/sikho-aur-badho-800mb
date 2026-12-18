// The visitor's IP address (QA S5 / A21): sign-in throttle, audit log.

/**
 * Express's "trust proxy" setting from TRUST_PROXY. Unset: 'loopback' — a reverse proxy on
 * this machine (nginx → 127.0.0.1) is believed about the visitor's address and https, and
 * nobody else is. A number is the count of proxies in front; any other text is passed on
 * (an address, a subnet, "loopback, linklocal", …). "false" / "0" / "off" turns it off.
 * @param {string|undefined} value
 * @returns {boolean|number|string}
 */
export function trustProxySetting(value) {
  const v = String(value ?? '').trim();
  if (!v) return 'loopback';
  if (['false', 'off', 'no'].includes(v.toLowerCase())) return false;
  if (/^\d+$/.test(v)) return Number(v) || false;
  return v;
}

/**
 * The request's IP address as people write it: an IPv4 visitor seen over IPv6
 * ("::ffff:203.0.113.7") is shown as "203.0.113.7".
 * @param {{ ip?: string }} req
 * @returns {string|null}
 */
export function clientIp(req) {
  const ip = String(req?.ip || '').trim();
  if (!ip) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return mapped ? mapped[1] : ip;
}
