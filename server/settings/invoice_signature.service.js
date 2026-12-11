import Setting from './setting.model.js';

// The authorised signatory's signature printed on every tax invoice PDF, above
// "Authorised Signatory" (super admin → Setting → Invoice Details → Signature).
// A PNG with a transparent background, kept in the settings collection as base64 so the
// PDF (made in the browser) can use it straight away.

const KEY = 'invoice_signature';
export const MAX_SIGNATURE_BYTES = 500 * 1024;
const MAX_SIDE_PX = 4000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function badRequest(message) {
    const err = new Error(message);
    err.statusCode = 400;
    return err;
}

/**
 * Checks the uploaded bytes are a PNG that can show through (an alpha channel, or a
 * transparent colour). Throws a 400 with the reason otherwise.
 * @param {Buffer} buf
 * @returns {{ width: number, height: number }}
 */
export function checkSignaturePng(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) throw badRequest('Please choose a PNG image.');
    if (buf.length > MAX_SIGNATURE_BYTES) throw badRequest('The signature image can be at most 500 KB.');
    if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE) || buf.toString('ascii', 12, 16) !== 'IHDR') {
        throw badRequest('The signature must be a PNG image.');
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colourType = buf[25];
    if (!width || !height || width > MAX_SIDE_PX || height > MAX_SIDE_PX) {
        throw badRequest(`The signature image must be at most ${MAX_SIDE_PX} × ${MAX_SIDE_PX} pixels.`);
    }
    // Colour types 4 (grey + alpha) and 6 (RGBA) have an alpha channel; any type can mark a
    // colour as transparent with a tRNS chunk (before the image data).
    const hasAlpha = colourType === 4 || colourType === 6;
    let hasTrns = false;
    for (let at = 8; at + 8 <= buf.length;) {
        const length = buf.readUInt32BE(at);
        const type = buf.toString('ascii', at + 4, at + 8);
        if (type === 'tRNS') { hasTrns = true; break; }
        if (type === 'IDAT' || type === 'IEND') break;
        at += 12 + length;
    }
    if (!hasAlpha && !hasTrns) {
        throw badRequest('The PNG has no transparent background. Please upload a signature saved with a transparent background.');
    }
    return { width, height };
}

/** The saved signature: { data_url, width, height, size, updatedAt }, or null when none. */
export async function getInvoiceSignature() {
    const doc = await Setting.findOne({ key: KEY }).select('value updatedAt').lean();
    const v = doc?.value;
    if (!v?.base64) return null;
    return {
        data_url: `data:image/png;base64,${v.base64}`,
        width: v.width,
        height: v.height,
        size: v.size,
        updatedAt: doc.updatedAt,
    };
}

/** Saves a checked PNG (bytes) as the signature. */
export async function setInvoiceSignature(buf, userId = null) {
    const { width, height } = checkSignaturePng(buf);
    await Setting.findOneAndUpdate(
        { key: KEY },
        { $set: { value: { base64: buf.toString('base64'), width, height, size: buf.length }, updatedBy: userId } },
        { upsert: true, runValidators: true },
    );
    return getInvoiceSignature();
}

/** Removes the signature (invoices then show only "Authorised Signatory"). */
export async function removeInvoiceSignature() {
    await Setting.deleteOne({ key: KEY });
    return null;
}
