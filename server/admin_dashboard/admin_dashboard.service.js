import { getAdminReport } from './admin_report.service.js';

// The super admin dashboard in one request: the Business Report (orders, revenue, courses
// sold, learners, completions, course validity / expiry, cancelled orders, audit log) —
// every number is counted by the database (admin_report.service.js).
export const getAdminDashboardSummary = async () => ({ report: await getAdminReport() });
