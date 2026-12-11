import express from 'express';
import { listAuditLog, listAuditAreas } from './audit_log.service.js';

// Mounted at /audit-log, super admin only (app.js).
//   GET /list    ?page&limit&q&userType&area&outcome=ok|failed&from&to&userId
//   GET /areas   the areas that appear in the log (filter options)
const Router = express.Router();

Router.get('/list', async (req, res, next) => {
    try {
        const { rows, total, page, limit } = await listAuditLog(req.query);
        res.status(200).json({
            status: 200, message: 'Successfully fetched.', data: rows, total,
            totalPages: Math.max(1, Math.ceil(total / limit)), currentPage: page,
        });
    } catch (error) { next(error); }
});

Router.get('/areas', async (req, res, next) => {
    try {
        const areas = (await listAuditAreas()).filter(Boolean).sort();
        res.status(200).json({ status: 200, message: 'Successfully fetched.', data: areas });
    } catch (error) { next(error); }
});

export default Router;
