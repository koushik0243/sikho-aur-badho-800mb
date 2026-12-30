import dotenv from 'dotenv';
dotenv.config();
// Before any model is compiled: every model records its changes for the audit log.
import './audit_log/audit_changes.js';
import './_helpers/db.js';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { toClientError } from './_helpers/friendlyError.js';
import compression from 'compression';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import protect, { requireSuperAdmin } from './middleware/authMiddleware.js';
// Which account types may use each API (super admin / store owner / learner): middleware/accountAccess.js
import { allowAccounts, ALL_ACCOUNTS, SUPERADMIN, STORE_OWNER, LEARNER } from './middleware/accountAccess.js';
import { guardUploads, mediaTokenRouter, mediaProtect } from './middleware/mediaAuth.js';
import { resumeVideoConversionsOnStartup } from './_helpers/resumeVideoConversions.js';
import { isAllowedOrigin } from './_helpers/allowedOrigins.js';

// Recreate __filename and __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

//Routes inclusion
import chapterRouter from './chapters/chapter.controller.js';
import courseCategoryRouter from './course_category/course_category.controller.js';
import courseSubCategoryRouter from './course_subcategory/course_subcategory.controller.js';
import courseRouter from './courses/course.controller.js';
import topicRouter from './topics/topic.controller.js';
import courseAssignmentRouter from './course_assignments/course_assignment.controller.js';

import organizationRouter from './organizations/organization.controller.js';
import creditRouter from './credits/credit.controller.js';

import organizationCourseRouter from './organization_course/organization_course.controller.js';
import subscriptionRouter from './subscription/subscription.controller.js';
import coursePricingRouter from './course_pricing/course_pricing.controller.js';
import planRouter from './plans/plan.controller.js';
import organizationCourseAssignmentRouter from './organization_course_assignment/organization_course_assignment.controller.js';
import organizationCreditAssignmentRouter from './organization_credit_assignment/organization_credit_assignment.controller.js';

import industryTypeRouter from './industry_type/industry_type.controller.js';
import departmentRouter from './departments/department.controller.js';
import designationRouter from './designations/designation.controller.js';
import paymentMethodRouter from './payment_methods/payment_method.controller.js';
import reportRouter from './reports/report.controller.js';
import orgReportRouter from './reports/org_report.controller.js';
import myReportRouter from './reports/my_report.controller.js';
import learnerBundleRouter from './learner_bundle/learner_bundle.controller.js';
import topicActivityRouter, { submissionVideo } from './topic_activity/topic_activity.controller.js';
import tagRouter from './tags/tag.controller.js';
import certificateTemplateRouter from './certificate_template/certificate_template.controller.js';
import roleRouter from './roles/role.controller.js';
import permissionRouter from './permissions/permission.controller.js';
import rolePermissionRouter from './role_permissions/role_permission.controller.js';
import userRouter from './users/user.controller.js';
import orderRouter from './orders/order.controller.js';
import invoiceRouter from './invoices/invoice.controller.js';
import courseSeatRouter from './course_seats/course_seat.controller.js';
import { razorpayWebhook } from './orders/razorpay.webhook.js';
import { describeRazorpaySetup } from './orders/razorpay.js';
import supportTicketRouter from './support_tickets/support_ticket.controller.js';
import creditUsedRouter from './credit_used/credit_used.controller.js';
import quizQuestionRouter from './quiz_questions/quiz_question.controller.js';
import quizAttemptRouter from './quiz_attempts/quiz_attempt.controller.js';
import aptitudeQuestionRouter from './aptitude_questions/aptitude_question.controller.js';
import aptitudeAttemptRouter from './aptitude_attempts/aptitude_attempt.controller.js';
import progressRouter from './progress/progress.controller.js';
import courseCompletionRouter, { verifyCertificatePublic } from './course_completions/course_completion.controller.js';
import noteRouter from './notes/note.controller.js';
import reviewRouter from './reviews/review.controller.js';
import speechRouter from './speech/speech.controller.js';
import organizationSignupRouter from './organization_signup/organization_signup.controller.js';
import orgDashboardRouter from './org_dashboard/org_dashboard.controller.js';
import adminDashboardRouter from './admin_dashboard/admin_dashboard.controller.js';
import activityLogRouter from './activity_log/activity_log.controller.js';
import settingRouter from './settings/setting.controller.js';
import auditLogRouter from './audit_log/audit_log.controller.js';
import openaiUsageRouter from './openai_usage/openai_usage.controller.js';
import { auditTrail } from './audit_log/audit_log.middleware.js';
import { trustProxySetting } from './_helpers/clientIp.js';
import notificationRouter from './notifications/notification.controller.js';
import { startNotificationScheduler } from './notifications/scheduler.js';

const app = express();
app.disable('x-powered-by');
// Behind a reverse proxy (nginx) req.ip must be the visitor's address (sign-in throttle,
// audit log) and req.secure must follow the proxy's https (Secure / __Host- sign-in
// cookies, _helpers/loginSession.js). By default only a proxy on this machine is believed
// (its X-Forwarded-For / X-Forwarded-Proto): nobody else can set those headers. A proxy on
// another machine: set TRUST_PROXY (e.g. 1 = one proxy in front, or its address).
app.set('trust proxy', trustProxySetting(process.env.TRUST_PROXY));
// The API and its files are never search results, on any site (QA F15).
app.use((req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive'); next(); });
// Security headers (QA F14): no MIME sniffing, no framing, HTTPS-only once served over
// HTTPS, and no browser features. The client (another origin) shows lesson images and
// videos from /uploads, so those may be loaded cross-origin. API answers are data, never a
// page, so they get a "load nothing" CSP; files under /uploads are left to their own type
// (a PDF opened in a new tab must still render).
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const apiCsp = helmet.contentSecurityPolicy({ useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } });
app.use((req, res, next) => (req.path.startsWith('/uploads/') ? next() : apiCsp(req, res, next)));
// Gzip/deflate every response above ~1KB (JSON list/pagination payloads are the main
// beneficiary — every page in the app fetches one of these on load). Cheap CPU cost,
// large win on payload transfer time, especially over mobile/slow connections.
app.use(compression());
// Razorpay webhook — before express.json(): the signature is checked against the exact raw
// body Razorpay sent. No login (Razorpay calls it); the signature is the authentication.
app.post('/razorpay/webhook', express.raw({ type: 'application/json', limit: '1mb' }), razorpayWebhook);
// A quiz submission carries every answer (a learner may answer hundreds), so it gets more room
// than the default 100 KB. Before the global parser, which skips a body already read.
app.use('/quiz-attempt/submit', express.json({ limit: '2mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// Audit log: every change and sign-in, recorded after the response (audit_log.middleware.js).
app.use(auditTrail);

// Sign-in is kept in httpOnly cookies (_helpers/loginSession.js), so browsers must send
// them on API calls (credentials) — only from the allowed sites (_helpers/allowedOrigins.js).
app.use(cookieParser());
app.use(cors({
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) callback(null, true);
    else callback(Object.assign(new Error('This site may not use the API.'), { statusCode: 403 }));
  },
  credentials: true,
  methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
  // Range: the assignment-video access check fetches one byte before streaming (lib/assignmentSubmission.js).
  // X-Auth-Slot: which sign-in a "Log in as" tab uses (_helpers/loginSession.js).
  allowedHeaders: "Content-Type, Origin, X-Requested-With, Accept, currency, timezone, country, Range, X-Auth-Slot",
  preflightContinue: false,
  optionsSuccessStatus: 204
}));

// Serve uploaded files as static assets (must come after cors so CORS headers are applied).
// Course content (lesson videos/images, assignments, intro videos) needs a media token — see middleware/mediaAuth.js.
app.use('/uploads', guardUploads, express.static(path.join(__dirname, 'public', 'uploads')));
app.use('/media', protect, mediaTokenRouter);

app.use('/course-category', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), courseCategoryRouter);
app.use('/course-subcategory', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), courseSubCategoryRouter);
app.use('/course', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), courseRouter);
app.use('/chapter', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), chapterRouter);
app.use('/topic', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), topicRouter);
app.use('/course-assignment', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN, STORE_OWNER] }), courseAssignmentRouter);

app.use('/course-pricing', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), coursePricingRouter);
app.use('/plan', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), planRouter);
app.use('/subscription', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN, STORE_OWNER] }), subscriptionRouter);

app.use('/organization', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN], routes: { 'PUT /update': [SUPERADMIN, STORE_OWNER] } }), organizationRouter);
app.use('/credit', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), creditRouter);

app.use('/organization-course', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN], routes: { 'POST /create': [SUPERADMIN, STORE_OWNER] } }), organizationCourseRouter);
app.use('/organization-course-assignment', protect, allowAccounts({ read: [SUPERADMIN], write: [SUPERADMIN] }), organizationCourseAssignmentRouter);
app.use('/organization-credit-assignment', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN], routes: { 'POST /create': [SUPERADMIN, STORE_OWNER] } }), organizationCreditAssignmentRouter);
app.use('/industry-type', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), industryTypeRouter);
app.use('/department', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), departmentRouter);
app.use('/designation', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), designationRouter);
app.use('/payment-method', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), paymentMethodRouter);
app.use('/report', protect, requireSuperAdmin, reportRouter);
app.use('/org-report', protect, allowAccounts({ read: [STORE_OWNER], write: [STORE_OWNER] }), orgReportRouter); // store owner: own organization only
app.use('/my-report', protect, allowAccounts({ read: [LEARNER], write: [LEARNER] }), myReportRouter);   // learner: own data only
app.use('/learner-bundle', protect, allowAccounts({ read: [LEARNER], write: [LEARNER] }), learnerBundleRouter); // learner pages' initial data in one request
// Submitted assignment videos are streamed straight into <video> tags (seekable, no 2 GB
// download first), so this one route also accepts the media token; see mediaProtect.
app.get('/topic-activity/submissions/:id/video', mediaProtect, submissionVideo);
app.use('/topic-activity', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER], routes: { 'POST /review': [SUPERADMIN, STORE_OWNER], 'POST /video-comment': [SUPERADMIN, STORE_OWNER, LEARNER] } }), topicActivityRouter);
app.use('/tags', protect, allowAccounts({ read: [SUPERADMIN], write: [SUPERADMIN] }), tagRouter);
app.use('/certificate-template', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), certificateTemplateRouter);
app.use('/role', protect, allowAccounts({ read: [SUPERADMIN], write: [SUPERADMIN] }), roleRouter);
app.use('/permission', protect, allowAccounts({ read: [SUPERADMIN], write: [SUPERADMIN] }), permissionRouter);
app.use('/role-permission', protect, allowAccounts({ read: [SUPERADMIN], write: [SUPERADMIN] }), rolePermissionRouter);
// Store owners read their own orders (scoped in order.controller.js) and check out their cart;
// super admin also buys courses for an organization (Add Course Assignment).
app.use('/order', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN], routes: { 'POST /purchase-courses': [SUPERADMIN], 'POST /razorpay': [STORE_OWNER] } }), orderRouter);
app.use('/invoice', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), invoiceRouter);
// Learner seats per course (read only; store owners see their own organization — course_seat.controller.js).
app.use('/course-seat', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [] }), courseSeatRouter);
app.use('/support-ticket', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN], routes: { 'POST /create': [SUPERADMIN, STORE_OWNER], 'GET /delete': [SUPERADMIN, STORE_OWNER] } }), supportTicketRouter);
app.use('/credit-used', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN], routes: { 'POST /create': [SUPERADMIN, STORE_OWNER] } }), creditUsedRouter);
app.use('/quiz-questions', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), quizQuestionRouter);
app.use('/quiz-attempt',   protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER] }), quizAttemptRouter);
app.use('/aptitude-questions', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [SUPERADMIN] }), aptitudeQuestionRouter);
app.use('/aptitude-attempt', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER] }), aptitudeAttemptRouter);
app.use('/progress',       protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER] }), progressRouter);
// Public: anyone can check a certificate number printed on a certificate (QA D4).
app.get('/certificate-verify/:no', verifyCertificatePublic);
app.use('/course-completion', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER] }), courseCompletionRouter);
app.use('/note', protect, allowAccounts({ read: [LEARNER], write: [LEARNER] }), noteRouter);
app.use('/review', protect, allowAccounts({ read: ALL_ACCOUNTS, write: [LEARNER] }), reviewRouter);
app.use('/speech', protect, allowAccounts({ read: ALL_ACCOUNTS, write: ALL_ACCOUNTS }), speechRouter);
// Public — self-service store owner signup, no auth required (creates its own org + owner account).
app.use('/signup', organizationSignupRouter);
app.use('/org-dashboard', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [STORE_OWNER] }), orgDashboardRouter);
app.use('/admin-dashboard', protect, requireSuperAdmin, adminDashboardRouter);
app.use('/audit-log', protect, requireSuperAdmin, auditLogRouter);
app.use('/openai-usage', protect, requireSuperAdmin, openaiUsageRouter);
app.use('/activity-log', protect, allowAccounts({ read: ALL_ACCOUNTS, write: ALL_ACCOUNTS }), activityLogRouter);
// Platform settings: GST % (store owners read it for the cart; super admin changes it on Setting).
// The signed-in user's bell notifications (always their own — notification.controller.js).
app.use('/notification', protect, allowAccounts({ read: ALL_ACCOUNTS, write: ALL_ACCOUNTS }), notificationRouter);
app.use('/setting', protect, allowAccounts({ read: [SUPERADMIN, STORE_OWNER], write: [SUPERADMIN] }), settingRouter);
app.use('/user', userRouter);

// Errors reach the page as plain messages; a technical one (e.g. the database can't be
// reached) is replaced by a message anyone understands and its detail goes to the log.
app.use((error, req, res, next) => {
  const { statusCode, message, isTechnical } = toClientError(error);
  if (isTechnical) console.error(`[${req.method} ${req.originalUrl}] ${error.name}: ${error.message}`);
  // A refusal (4xx) may name the form field it is about and carry details for the page,
  // e.g. 409 { field: 'title' } or the courses that still use a category.
  const extra = statusCode >= 400 && statusCode < 500
    ? { ...(error.field ? { field: error.field } : {}), ...(error.data !== undefined ? { data: error.data } : {}) }
    : {};
  res.status(statusCode).json({ status: statusCode, message, ...extra });
});

// How many new connections may wait to be accepted. Node's default (511) refused
// connections (ECONNREFUSED) when 1000 learners opened the course at the same moment in
// the load test; the OS caps this value (Linux: net.core.somaxconn).
const LISTEN_BACKLOG = Number(process.env.LISTEN_BACKLOG) || 4096;

const server = app.listen({ port: Number(process.env.PORT), backlog: LISTEN_BACKLOG }, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
    // Payment setup at a glance (once, not per cluster worker); never prints a key.
    if (!process.env.WORKER_INDEX || process.env.WORKER_INDEX === '0') console.log(describeRazorpaySetup());
});

// Node allows 5 minutes by default to receive a whole request, which cuts off lesson-video
// uploads (up to 2 GB) on slower connections. Allow 1 hour. (A reverse proxy in front of
// this server, e.g. nginx client_max_body_size / timeouts, must allow 2 GB uploads too.)
const LONG_REQUEST_TIMEOUT_MS = 60 * 60 * 1000;
server.requestTimeout = LONG_REQUEST_TIMEOUT_MS;

// Videos still being converted to browser-safe MP4 when the server last stopped.
// Under cluster.js only worker 0 does this, so each video is converted once.
if (!process.env.WORKER_INDEX || process.env.WORKER_INDEX === '0') resumeVideoConversionsOnStartup();

// Daily course / learner expiry reminders — scheduled in worker 0 only (notifications/scheduler.js).
startNotificationScheduler();

