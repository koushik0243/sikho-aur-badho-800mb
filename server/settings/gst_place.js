import mongoose from 'mongoose';
import Organization from '../organizations/organization.model.js';
import { getGstRates, GST_INTRA, GST_INTER } from './setting.service.js';
import { getInvoiceCompany } from './invoice_company.service.js';

// Which GST an organization pays (place of supply):
//   • its state is the company's state (Setting → Invoice Details → State / State Code)
//     → CGST + SGST (intra-state)
//   • another state → IGST (inter-state)
//   • either state unknown → CGST + SGST, as before IGST existed
// States are compared by their GST code, so "Uttar Pradesh", "uttar pradesh" and code 09
// all match.

const GST_STATE_CODES = {
    'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05',
    haryana: '06', delhi: '07', 'new delhi': '07', 'nct of delhi': '07', rajasthan: '08', 'uttar pradesh': '09',
    bihar: '10', sikkim: '11', 'arunachal pradesh': '12', nagaland: '13', manipur: '14', mizoram: '15',
    tripura: '16', meghalaya: '17', assam: '18', 'west bengal': '19', jharkhand: '20', odisha: '21', orissa: '21',
    chhattisgarh: '22', 'madhya pradesh': '23', gujarat: '24', 'dadra and nagar haveli and daman and diu': '26',
    'daman and diu': '26', 'dadra and nagar haveli': '26', maharashtra: '27', karnataka: '29', goa: '30',
    lakshadweep: '31', kerala: '32', 'tamil nadu': '33', puducherry: '34', pondicherry: '34',
    'andaman and nicobar islands': '35', telangana: '36', 'andhra pradesh': '37', ladakh: '38',
};

const normalizeState = (name) => String(name || '').toLowerCase().replace(/&/g, 'and')
    .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

/** The GST code of a state name ("Uttar Pradesh" → "09"), or '' when unknown. */
export function gstStateCode(stateName) {
    return GST_STATE_CODES[normalizeState(stateName)] || '';
}

/**
 * 'inter' when the two states are known and different, otherwise 'intra'.
 * @param {string} orgState the organization's state name
 * @param {{ state?: string, state_code?: string }} company Invoice Details
 */
export function supplyType(orgState, company = {}) {
    const orgName = normalizeState(orgState);
    const companyName = normalizeState(company.state);
    const orgCode = gstStateCode(orgState);
    const companyCode = /^\d{2}$/.test(String(company.state_code || '')) ? String(company.state_code) : gstStateCode(company.state);
    if (orgCode && companyCode) return orgCode === companyCode ? GST_INTRA : GST_INTER;
    if (orgName && companyName) return orgName === companyName ? GST_INTRA : GST_INTER;
    return GST_INTRA;
}

/**
 * The GST rates for a buyer in `state` (the billing address's state = place of supply):
 * { type, cgst, sgst, igst, orgState, companyState } like gstRatesForOrg.
 * @param {string} state
 */
export async function gstRatesForState(state) {
    const [rates, company] = await Promise.all([getGstRates(), getInvoiceCompany()]);
    return { ...rates, type: supplyType(state, company), orgState: state || '', companyState: company.state || '', companyStateCode: (/^\d{2}$/.test(String(company.state_code || '')) ? String(company.state_code) : gstStateCode(company.state)) };
}

/**
 * The GST rates an organization pays, with the type that applies:
 * { type: 'intra'|'inter', cgst, sgst, igst, orgState, companyState }.
 * @param {string} orgId
 */
export async function gstRatesForOrg(orgId) {
    const [rates, company, org] = await Promise.all([
        getGstRates(),
        getInvoiceCompany(),
        orgId && mongoose.isValidObjectId(String(orgId))
            ? Organization.findById(String(orgId)).select('org_state').lean()
            : null,
    ]);
    return {
        ...rates,
        type: supplyType(org?.org_state, company),
        orgState: org?.org_state || '',
        companyState: company.state || '',
        companyStateCode: (/^\d{2}$/.test(String(company.state_code || '')) ? String(company.state_code) : gstStateCode(company.state)),
    };
}
