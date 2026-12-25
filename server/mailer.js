import nodemailer from 'nodemailer';
import { config } from './config.js';
import { settings } from './db.js';

const transport = config.smtp && nodemailer.createTransport(config.smtp);
export const mailEnabled = !!transport;

export async function sendMail(to, subject, text) {
  if (!transport) return;
  await transport.sendMail({ from: config.smtp.from, to, subject: `${subject} – ${settings().site_name}`, text });
}
