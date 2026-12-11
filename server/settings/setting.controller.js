import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { requireSuperAdmin } from '../middleware/authMiddleware.js';
import { getGstRates, setGstRates, parseGstPercent, MAX_GST_PERCENT } from './setting.service.js';
import { gstRatesForOrg } from './gst_place.js';
import { requester, STORE_OWNER, SUPERADMIN } from '../middleware/accountAccess.js';
import { getInvoiceCompany, setInvoiceCompany, parseInvoiceCompany } from './invoice_company.service.js';
import { getInvoiceSignature, setInvoiceSignature, removeInvoiceSignature, MAX_SIGNATURE_BYTES } from './invoice_signature.service.js';

// GET /gst  { cgst_percent, sgst_percent, igst_percent, gst_percent, applies }
//           gst_percent = CGST + SGST. applies: which GST an organization pays —
//           { type: 'intra' (CGST + SGST) | 'inter' (IGST), org_state, company_state } —
//           for a store owner their own organization; for the super admin ?orgId=…; else null.
// PUT /gst  { cgst_percent, sgst_percent, igst_percent }  super admin only
// GET /invoice-company  the seller's details printed on tax invoices (store owners read it
//                       to make their invoice PDFs); PUT super admin only (Setting page)
// GET    /invoice-signature  { data_url, width, height, size, updatedAt } | null
// POST   /invoice-signature  multipart "signature": a transparent PNG (super admin only)
// DELETE /invoice-signature  removes it (super admin only)
const Router = express.Router();

const gstData = ({ cgst, sgst, igst }, applies = null) => ({
    cgst_percent: cgst,
    sgst_percent: sgst,
    igst_percent: igst,
    gst_percent: Math.round((cgst + sgst) * 100) / 100,
    applies,
});

/** The organization whose GST type is asked for: a store owner's own, or ?orgId= for the super admin. */
async function orgForGst(req) {
    const me = await requester(req);
    if (me?.user_type === STORE_OWNER) return me.orgId || null;
    const asked = req.query?.orgId;
    if (me?.user_type === SUPERADMIN && asked && mongoose.isValidObjectId(String(asked))) return String(asked);
    return null;
}

const getGst = async (req, res, next) => {
    try {
        const orgId = await orgForGst(req);
        if (!orgId) {
            return res.status(200).json({ status: 200, message: 'Successfully fetched.', data: gstData(await getGstRates()) });
        }
        const rates = await gstRatesForOrg(orgId);
        const applies = { type: rates.type, org_state: rates.orgState, company_state: rates.companyState, company_state_code: rates.companyStateCode || '' };
        res.status(200).json({ status: 200, message: 'Successfully fetched.', data: gstData(rates, applies) });
    } catch (error) { next(error); }
};

const updateGst = async (req, res, next) => {
    try {
        const cgst = parseGstPercent(req.body?.cgst_percent);
        const sgst = parseGstPercent(req.body?.sgst_percent);
        if (cgst === null || sgst === null) {
            return res.status(400).json({ status: 400, message: `CGST and SGST must each be a number from 0 to ${MAX_GST_PERCENT}.` });
        }
        // IGST left out (older clients): keep the saved rate.
        const igstRaw = req.body?.igst_percent;
        const igst = igstRaw === undefined ? (await getGstRates()).igst : parseGstPercent(igstRaw);
        if (igst === null) {
            return res.status(400).json({ status: 400, message: `IGST must be a number from 0 to ${MAX_GST_PERCENT}.` });
        }
        if (cgst + sgst > MAX_GST_PERCENT) {
            return res.status(400).json({ status: 400, message: `CGST and SGST together can be at most ${MAX_GST_PERCENT}%.` });
        }
        const userId = mongoose.isValidObjectId(req.user?._id) ? req.user._id : null;
        const saved = await setGstRates({ cgst, sgst, igst }, userId);
        res.status(200).json({ status: 200, message: 'GST updated.', data: gstData(saved) });
    } catch (error) { next(error); }
};

const getCompany = async (req, res, next) => {
    try {
        res.status(200).json({ status: 200, message: 'Successfully fetched.', data: await getInvoiceCompany() });
    } catch (error) { next(error); }
};

const updateCompany = async (req, res, next) => {
    try {
        let values;
        try {
            values = parseInvoiceCompany(req.body);
        } catch (err) {
            return res.status(400).json({ status: 400, message: err.message, field: err.field });
        }
        const userId = mongoose.isValidObjectId(req.user?._id) ? req.user._id : null;
        const data = await setInvoiceCompany(values, userId);
        res.status(200).json({ status: 200, message: 'Invoice details updated.', data });
    } catch (error) { next(error); }
};

// The signature file is read into memory (at most 500 KB) and checked before it is saved.
const signatureUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_SIGNATURE_BYTES, files: 1 } }).single('signature');

const getSignature = async (req, res, next) => {
    try {
        res.status(200).json({ status: 200, message: 'Successfully fetched.', data: await getInvoiceSignature() });
    } catch (error) { next(error); }
};

const uploadSignature = (req, res, next) => {
    signatureUpload(req, res, async (uploadErr) => {
        try {
            if (uploadErr) {
                const message = uploadErr.code === 'LIMIT_FILE_SIZE'
                    ? 'The signature image can be at most 500 KB.'
                    : 'Could not read the uploaded file. Please try again.';
                return res.status(400).json({ status: 400, message });
            }
            if (!req.file) return res.status(400).json({ status: 400, message: 'Please choose a PNG image.' });
            const userId = mongoose.isValidObjectId(req.user?._id) ? req.user._id : null;
            const data = await setInvoiceSignature(req.file.buffer, userId);
            res.status(200).json({ status: 200, message: 'Signature saved.', data });
        } catch (error) {
            if (error.statusCode === 400) return res.status(400).json({ status: 400, message: error.message });
            next(error);
        }
    });
};

const deleteSignature = async (req, res, next) => {
    try {
        await removeInvoiceSignature();
        res.status(200).json({ status: 200, message: 'Signature removed.', data: null });
    } catch (error) { next(error); }
};

Router.get('/gst', getGst);
Router.put('/gst', requireSuperAdmin, updateGst);
Router.get('/invoice-company', getCompany);
Router.put('/invoice-company', requireSuperAdmin, updateCompany);
Router.get('/invoice-signature', getSignature);
Router.post('/invoice-signature', requireSuperAdmin, uploadSignature);
Router.delete('/invoice-signature', requireSuperAdmin, deleteSignature);

export default Router;
