/** Envoi de mails via SMTP (mailpit en dev, Brevo en production). */
import nodemailer, { type Transporter } from "nodemailer";

let transporter: Transporter | undefined;

function transport() {
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

export async function sendMail(opts: { to: string; subject: string; text: string; html?: string }) {
  return transport().sendMail({ from: process.env.SMTP_FROM, ...opts });
}
