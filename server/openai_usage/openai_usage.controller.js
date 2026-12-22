import express from 'express';
import { usageSummary } from './openai_usage.service.js';
import { fetchOpenAIRecords } from './openai_admin.js';
import { listCredits, addCredit, editCredit, deleteCredit } from './openai_credits.service.js';

// Mounted at /openai-usage, super admin only (app.js).
//   GET /credits ?page&limit            credits added, newest first, with used / balance each + totals
//   POST /credits { amountUsd, addedOn, note }   PUT /credits/:id   DELETE /credits/:id
//   GET /summary                         our call log's totals, last failure, out-of-credits flag
//   GET /openai-records ?days            OpenAI's own cost / usage records (needs OPENAI_ADMIN_KEY)
const Router = express.Router();

Router.get('/summary', async (req, res, next) => {
  try { res.status(200).json({ status: 200, message: 'Successfully fetched.', data: await usageSummary() }); } catch (error) { next(error); }
});

Router.get('/openai-records', async (req, res, next) => {
  try { res.status(200).json({ status: 200, message: 'Successfully fetched.', data: await fetchOpenAIRecords(req.query.days) }); } catch (error) { next(error); }
});

// Credits added to the OpenAI account (with used / balance per entry and the remaining total).
Router.get('/credits', async (req, res, next) => {
  try {
    const { rows, total, page, limit, summary } = await listCredits(req.query);
    res.status(200).json({ status: 200, message: 'Successfully fetched.', data: rows, total, totalPages: Math.max(1, Math.ceil(total / limit)), currentPage: page, summary });
  } catch (error) { next(error); }
});

const userIdOf = (req) => req.user?._id || req.user?.id || null;

Router.post('/credits', async (req, res, next) => {
  try { res.status(201).json({ status: 201, message: 'Credit added.', data: await addCredit(req.body, userIdOf(req)) }); } catch (error) { next(error); }
});

Router.put('/credits/:id', async (req, res, next) => {
  try { res.status(200).json({ status: 200, message: 'Credit updated.', data: await editCredit(req.params.id, req.body, userIdOf(req)) }); } catch (error) { next(error); }
});

Router.delete('/credits/:id', async (req, res, next) => {
  try { res.status(200).json({ status: 200, message: 'Credit deleted.', data: await deleteCredit(req.params.id) }); } catch (error) { next(error); }
});

export default Router;
