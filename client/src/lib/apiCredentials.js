import axios from 'axios';
import { API_URL } from './constant';
import { authHeaders } from '../utils/authSession';

// The sign-in is in httpOnly cookies the API sets (server/_helpers/loginSession.js). Every
// axios call to the API sends them (withCredentials) and, in a super admin's "Log in as"
// tab, the header naming that tab's cookie slot. Calls to other sites are left alone.
// Installed once from src/instrumentation-client.js, before any page code runs.

const API_ORIGIN = (() => {
  try { return new URL(API_URL).origin; } catch { return null; }
})();

/** True for a request to this app's API (an absolute URL under API_URL, or its origin). */
function isApiRequest(config) {
  const url = String(config?.url || '');
  if (!API_ORIGIN || !url) return false;
  try {
    return new URL(url, config.baseURL || API_URL).origin === API_ORIGIN;
  } catch {
    return false;
  }
}

export function installApiCredentials() {
  if (typeof window === 'undefined' || window.__apiCredentials) return;
  window.__apiCredentials = true;
  axios.interceptors.request.use((config) => {
    if (!isApiRequest(config)) return config;
    const slotHeaders = authHeaders();
    Object.entries(slotHeaders).forEach(([name, value]) => {
      if (typeof config.headers?.set === 'function') config.headers.set(name, value);
      else config.headers = { ...(config.headers || {}), [name]: value };
    });
    return { ...config, withCredentials: true };
  });
}
