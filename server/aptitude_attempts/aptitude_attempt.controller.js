import express from 'express';
import mongoose from 'mongoose';
import * as Service from './aptitude_attempt.service.js';
import { assertLearnerCanAccessCourse } from '../_helpers/learnerCourseAccess.js';
import { canViewLearner } from '../_helpers/canViewLearner.js';

const Router = express.Router();

/** Seconds the learner spent (sent by the player): whole seconds up to a day, else not recorded. */
const cleanSeconds = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 86400 ? n : null;
};

const submit = async (req, res, next) => {
  try {
    const { courseId, answers, timeTakenSec } = req.body;
    if (!courseId || !Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ status: 400, message: 'courseId and answers are required.' });
    }
    // The aptitude test counts only for a course assigned to this learner (404 otherwise).
    await assertLearnerCanAccessCourse(req, courseId);
    const attempt = await Service.submitAttempt({
      userId: req.user._id,
      courseId,
      answers,
      timeTakenSec: cleanSeconds(timeTakenSec),
    });
    res.status(200).json({ status: 200, message: 'Aptitude test evaluated.', data: attempt });
  } catch (error) {
    next(error);
  }
};

// GET  /start?courseId=  → { startedAt, elapsedSec } when the learner already started the test
//                          (a reload resumes it), else null.
// POST /start { courseId } → starts it (or returns the start already recorded). 409 once taken.
const getStart = async (req, res, next) => {
  try {
    const { courseId } = req.query;
    if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({ status: 400, message: 'courseId is required.' });
    await assertLearnerCanAccessCourse(req, courseId);
    const data = await Service.getTestStart({ userId: req.user._id, courseId });
    res.status(200).json({ status: 200, message: 'Success.', data });
  } catch (error) {
    next(error);
  }
};

const start = async (req, res, next) => {
  try {
    const { courseId } = req.body || {};
    if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({ status: 400, message: 'courseId is required.' });
    await assertLearnerCanAccessCourse(req, courseId);
    const data = await Service.startTest({ userId: req.user._id, courseId });
    res.status(200).json({ status: 200, message: 'Aptitude test started.', data });
  } catch (error) {
    next(error);
  }
};

const list = async (req, res, next) => {
  try {
    const { courseId } = req.query;
    // Without a courseId this is the learner's own attempts on every course; with one, the
    // course must be assigned to them.
    if (courseId) await assertLearnerCanAccessCourse(req, courseId);
    const data = await Service.listAttempts({ userId: req.user._id, courseId: courseId || null });
    res.status(200).json({ status: 200, message: 'Success.', data });
  } catch (error) {
    next(error);
  }
};

// GET /aptitude-attempt/learner?userId=&courseId= → one learner's aptitude attempts on a
// course, newest first (super admin: any learner; store owner / org admin: their own
// organization's learners — the Aptitude Result page).
const learnerAttempts = async (req, res, next) => {
  try {
    const { userId, courseId } = req.query;
    if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(courseId)) {
      return res.status(400).json({ status: 400, message: 'Valid userId and courseId are required.' });
    }
    if (!(await canViewLearner(req.user, userId))) {
      return res.status(403).json({ status: 403, message: 'Not allowed to view this learner.' });
    }
    const data = await Service.listAttempts({ userId, courseId });
    res.status(200).json({ status: 200, message: 'Success.', data });
  } catch (error) {
    next(error);
  }
};

Router.get('/start',   getStart);
Router.post('/start',  start);
Router.post('/submit', submit);
Router.get('/list',     list);
Router.get('/learner',  learnerAttempts);

export default Router;
