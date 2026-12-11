import Setting from './setting.model.js';

// The seller's details printed on every tax invoice PDF (super admin → Setting → Invoice
// Details): company name and address, GSTIN / PAN / state code, SAC code, contact, bank
// account, jurisdiction and the declaration / terms text. Stored as one settings document.
// Until saved, the defaults below (from the company's invoice template) are used.

const KEY = 'invoice_company';

export const INVOICE_COMPANY_DEFAULTS = Object.freeze({
    company_name: 'SIKHOAURBADHO',
    address: 'Plumeria Garden, Omicron 3rd, Greater Noida - 201310',
    state: 'Uttar Pradesh',
    state_code: '09',
    gstin: '',
    pan: '',
    sac_code: '',
    phone: '',
    email: '',
    website: 'sikhoaurbadho.com',
    bank_account_name: 'SIKHOAURBADHO',
    bank_name: '',
    bank_account_no: '',
    bank_branch: '',
    bank_ifsc: '',
    upi_id: '',
    jurisdiction: 'GREATER NOIDA (GAUTAM BUDDHA NAGAR)',
    declaration: 'We declare that this invoice shows the actual price of the services described and that all particulars are true and correct.',
    terms: [
        'Online program; access is provided through the LMS account.',
        "Refund, if any, as per the company's Refund Policy.",
        "Course content is for the enrolled student's personal use only; sharing or recording is not allowed.",
    ].join('\n'),
});

// field → [max length, pattern (after trimming / capitals), message]
const RULES = {
    company_name:      [100, null, null],
    address:           [300, null, null],
    state:             [60, null, null],
    state_code:        [2, /^\d{2}$/, 'State code must be 2 digits, e.g. 09.'],
    gstin:             [15, /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GSTIN must be 15 characters, e.g. 09ABCDE1234F1Z5.'],
    pan:               [10, /^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must be 10 characters, e.g. ABCDE1234F.'],
    sac_code:          [8, /^\d{4,8}$/, 'SAC code must be 4 to 8 digits, e.g. 999293.'],
    phone:             [30, /^[+\d][\d\s-]{5,28}$/, 'Enter a valid phone number.'],
    email:             [120, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'],
    website:           [120, /^[^\s]+\.[^\s]+$/, 'Enter a valid website, e.g. sikhoaurbadho.com.'],
    bank_account_name: [100, null, null],
    bank_name:         [100, null, null],
    bank_account_no:   [20, /^\d{6,20}$/, 'Account number must be 6 to 20 digits.'],
    bank_branch:       [100, null, null],
    bank_ifsc:         [11, /^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC must be 11 characters, e.g. SBIN0001234.'],
    upi_id:            [60, /^[\w.-]{2,}@[A-Za-z][\w.-]*$/, 'Enter a valid UPI ID, e.g. name@bank.'],
    jurisdiction:      [100, null, null],
    declaration:       [500, null, null],
    terms:             [1000, null, null],
};
// Stored and printed in capitals.
const UPPERCASE = new Set(['gstin', 'pan', 'bank_ifsc']);
const LABELS = {
    company_name: 'Company name', address: 'Address', state: 'State', state_code: 'State code', gstin: 'GSTIN',
    pan: 'PAN', sac_code: 'SAC code', phone: 'Phone', email: 'Email', website: 'Website',
    bank_account_name: "A/c holder's name", bank_name: 'Bank name', bank_account_no: 'Account number',
    bank_branch: 'Branch', bank_ifsc: 'IFSC', upi_id: 'UPI ID', jurisdiction: 'Jurisdiction',
    declaration: 'Declaration', terms: 'Terms & conditions',
};

function badRequest(message, field) {
    const err = new Error(message);
    err.statusCode = 400;
    err.field = field;
    return err;
}

/**
 * Validated invoice details from the Setting form. Every field is optional (blank prints
 * "—") except the company name; a filled field must match its format.
 * @returns {object} the cleaned values, one per field
 */
export function parseInvoiceCompany(body = {}) {
    const out = {};
    for (const [field, [max, pattern, message]] of Object.entries(RULES)) {
        const raw = body[field];
        if (raw != null && typeof raw !== 'string' && typeof raw !== 'number') throw badRequest(`${LABELS[field]} is not valid.`, field);
        let value = String(raw ?? '').replace(/\r\n/g, '\n').trim();
        if (field !== 'declaration' && field !== 'terms' && field !== 'address') value = value.replace(/\s+/g, ' ');
        if (UPPERCASE.has(field)) value = value.toUpperCase();
        if (value.length > max) throw badRequest(`${LABELS[field]} can be at most ${max} characters.`, field);
        if (value && pattern && !pattern.test(value)) throw badRequest(message, field);
        out[field] = value;
    }
    if (!out.company_name) throw badRequest('Please enter the company name.', 'company_name');
    return out;
}

/** The invoice details, with defaults for anything never saved. */
export async function getInvoiceCompany() {
    const doc = await Setting.findOne({ key: KEY }).select('value').lean();
    const saved = doc?.value && typeof doc.value === 'object' ? doc.value : {};
    const out = { ...INVOICE_COMPANY_DEFAULTS };
    for (const field of Object.keys(RULES)) {
        if (typeof saved[field] === 'string') out[field] = saved[field];
    }
    return out;
}

/** Saves the invoice details (already validated with parseInvoiceCompany). */
export async function setInvoiceCompany(values, userId = null) {
    await Setting.findOneAndUpdate(
        { key: KEY },
        { $set: { value: values, updatedBy: userId } },
        { upsert: true, runValidators: true },
    );
    return getInvoiceCompany();
}
