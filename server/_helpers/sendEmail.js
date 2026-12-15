import nodemailer from "nodemailer";
import mongoose from "mongoose";
import { ownerIdsInRecipients, resolveRecipients } from "./selfLearner.js";

/**
 * The real addresses for "to": a store owner's linked learner (internal address, see
 * selfLearner.js) gets its mail at the owner's current email.
 * @returns {Promise<string[]>}
 */
async function realRecipients(to) {
  const ownerIds = ownerIdsInRecipients(to);
  const ownerEmails = new Map();
  if (ownerIds.length) {
    const owners = await mongoose.connection.db.collection("users")
      .find({ _id: { $in: ownerIds.map(id => new mongoose.Types.ObjectId(id)) }, deletedAt: null }, { projection: { email: 1 } })
      .toArray();
    owners.forEach(o => ownerEmails.set(String(o._id), o.email));
  }
  return resolveRecipients(to, ownerEmails);
}

export const sendEmail = async (to, subject, body, options = {}) => {
  const recipients = await realRecipients(to);
  if (!recipients.length) return; // e.g. a linked learner whose owner account is gone
  const senderEmail = options.senderEmail || process.env.EMAIL_SENDER_ADDRESS;
  const senderName = options.senderName || process.env.EMAIL_SENDER_NAME;
  const fromAddress = senderName ? `${senderName} <${senderEmail}>` : senderEmail;

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.USER_EMAIL,
      pass: process.env.USER_PASSWORD
    }
  });

  const mailOptions = {
    from: fromAddress,
    to: recipients.join(", "),
    subject: subject,
    html: body
  };

  await transporter.sendMail(mailOptions);
};