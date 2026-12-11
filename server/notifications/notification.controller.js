import express from 'express';
import { requester } from '../middleware/accountAccess.js';
import * as Notifications from './notification.service.js';

// The signed-in user's bell (every account type; app.js mounts it at /notification).
// Always the caller's own notifications — no user id is ever taken from the request.
const Router = express.Router();

const myId = async (req) => (await requester(req))?._id || null;

// GET /notification/mine?page=&limit= → { items, unreadCount, total, page, limit, hasMore }
const listMine = async (req, res, next) => {
    try {
        const data = await Notifications.listMine(await myId(req), { page: req.query.page, limit: req.query.limit });
        res.status(200).json({ status: 200, message: 'Successfully fetched.', data });
    } catch (error) {
        next(error);
    }
};

// POST /notification/mark-read/:id → { data: { _id, read, readAt }, unreadCount }
const markRead = async (req, res, next) => {
    try {
        const userId = await myId(req);
        const data = await Notifications.markRead(userId, req.params.id);
        const unreadCount = await Notifications.unreadCount(userId);
        res.status(200).json({ status: 200, message: 'Marked as read.', data, unreadCount });
    } catch (error) {
        next(error);
    }
};

// POST /notification/mark-all-read → { data: { updated }, unreadCount: 0 }
const markAllRead = async (req, res, next) => {
    try {
        const data = await Notifications.markAllRead(await myId(req));
        res.status(200).json({ status: 200, message: 'All marked as read.', data, unreadCount: 0 });
    } catch (error) {
        next(error);
    }
};

// DELETE /notification/clear → { data: { deleted } }
const clearMine = async (req, res, next) => {
    try {
        const data = await Notifications.clearMine(await myId(req));
        res.status(200).json({ status: 200, message: 'Notifications cleared.', data });
    } catch (error) {
        next(error);
    }
};

Router.get('/mine', listMine);
Router.post('/mark-read/:id', markRead);
Router.post('/mark-all-read', markAllRead);
Router.delete('/clear', clearMine);

export default Router;
