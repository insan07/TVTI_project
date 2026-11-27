import { CredentialMail, renderCredentialEmail } from '../utils/credentialEmail';
import { renderTvtiEmail } from '../utils/emailTemplate';
import dns from 'dns';
import * as nodemailer from 'nodemailer';

if (dns.setDefaultResultOrder) {
  try {
    dns.setDefaultResultOrder('ipv4first');
  } catch (e) {}
}

const getTransporter = () => {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER?.trim();
  const rawPass = process.env.SMTP_PASS || process.env.SMTP_PASSWORD;
  const pass = rawPass ? rawPass.replace(/\s+/g, '') : undefined;

  if (!user || !pass) {
    return null;
  }

  // An explicit host/port takes priority over a service preset. Nodemailer
  // otherwise replaces SMTP_PORT (for example Gmail's configured STARTTLS 587).
  if (!host && process.env.SMTP_SERVICE === 'gmail') {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user,
        pass,
      },
      connectionTimeout: 8000,
      greetingTimeout: 5000,
      socketTimeout: 8000,
    });
  }

  if (!host) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
    connectionTimeout: 8000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    tls: {
      rejectUnauthorized: false,
    },
  });
};

const getDefaultFromAddress = () =>
  process.env.MAIL_FROM?.trim() ||
  process.env.SMTP_FROM?.trim() ||
  (process.env.SMTP_USER?.includes('@') ? `"Twintec Vocational Training Institute" <${process.env.SMTP_USER.trim()}>` : undefined) ||
  '"Twintec Vocational Training Institute" <admissions@tvti.edu>';

type EmailDelivery = { success: boolean; simulated?: boolean };
type OtpMail = { to: string; otp: string };

async function deliver(to: string, message: ReturnType<typeof renderTvtiEmail>) {
  const transporter = getTransporter();
  if (!transporter) {
    throw Object.assign(new Error('TVTI email delivery is not configured.'), { code: 'SMTP_NOT_CONFIGURED' });
  }
  const result = await transporter.sendMail({ from: getDefaultFromAddress(), to, ...message });
  if (!result.accepted?.length || result.rejected?.some(address => String(address).toLowerCase() === to.toLowerCase())) {
    throw Object.assign(new Error('The email provider did not accept the email.'), { code: 'SMTP_RECIPIENT_REJECTED' });
  }
  return { success: true };
}

async function tryDelivery(to: string, message: ReturnType<typeof renderTvtiEmail>): Promise<EmailDelivery> {
  try {
    return await deliver(to, message);
  } catch {
    return { success: false };
  }
}

export const sendOtpEmail = ({ to, otp }: OtpMail) =>
  deliver(to, renderTvtiEmail(`Twintec Verification Code: ${otp}`, 'Verify Your Email',
    `Your Twintec verification code is: ${otp}\n\nThis code expires in 10 minutes. Keep it private.`));

export const sendPasswordResetOtpEmail = ({ to, otp }: OtpMail) =>
  tryDelivery(to, renderTvtiEmail(`TVTI Password Reset Verification Code: ${otp}`, 'Reset Your Password',
    `Your TVTI password reset verification code is: ${otp}\n\nThis code expires in 10 minutes. If you did not request a password reset, you can ignore this email.`));

export const sendPasswordChangeOtpEmail = ({ to, otp }: OtpMail) =>
  tryDelivery(to, renderTvtiEmail('TVTI - Confirm your password change', 'Confirm Your Password Change',
    `Your TVTI password change verification code is: ${otp}\n\nThis code expires in 10 minutes and can be used once. If you did not request this change, keep the code private and ignore this email.`));

export const sendApplicationSubmissionEmail = ({ to, studentName }: { to: string; studentName: string }) =>
  tryDelivery(to, renderTvtiEmail(`Twintec Course Application Confirmation - ${studentName}`, 'Course Application Received', [
    `Dear ${studentName},`,
    'We received your course application. It is now pending review by TVTI Admissions.',
    'If your application is approved, we will email your registration number and temporary password to this address.',
  ].join('\n\n')));

export const sendAccountCredentialsEmail = (options: CredentialMail) => tryDelivery(options.to, renderCredentialEmail(options));

export const sendApprovalEmail = (options: CredentialMail) => sendAccountCredentialsEmail({ ...options, role: 'student' });

type BatchMail = {
  to: string; studentName: string; registrationNumber: string;
  courseName: string; batchName: string; startDate: string; endDate: string;
};

export const sendBatchAssignmentEmail = ({ to, studentName, registrationNumber, courseName, batchName, startDate, endDate }: BatchMail) =>
  deliver(to, renderTvtiEmail('TVTI Course and Batch Assignment', 'Course and Batch Assignment', [
    `Dear ${studentName},`, 'You have been enrolled in the following course and batch.',
    `Registration Number: ${registrationNumber}\nCourse: ${courseName}\nBatch: ${batchName}\nStart Date: ${startDate}\nEnd Date: ${endDate}`,
    'Sign in to the TVTI portal for more information.',
  ].join('\n\n')));

export const sendRejectionEmail = ({ to, name, rejectionReason }: { to: string; name: string; rejectionReason: string }) =>
  tryDelivery(to, renderTvtiEmail('TVTI Application Status — Rejection Notice & Resubmission Information', 'Application Rejected', [
    `Dear ${name},`, 'Your TVTI application was rejected.', `Reason: ${rejectionReason}`,
    'You can submit a new application through the TVTI website.',
  ].join('\n\n')));

export const sendDeactivationEmail = ({ to, studentName, registrationNumber }: { to: string; studentName: string; registrationNumber: string }) =>
  deliver(to, renderTvtiEmail('TVTI Account Deactivated', 'Account Deactivated', [
    `Dear ${studentName},`, 'TVTI Administration has deactivated your student account.',
    `Registration Number: ${registrationNumber}`, 'Contact TVTI if you need help accessing your account.',
  ].join('\n\n')));

export const sendRawEmail = (to: string, subject: string, body: string) =>
  tryDelivery(to, renderTvtiEmail(subject, subject.replace(/^TVTI - /, ''), body));

export const sendCertificateVerificationOtpEmail = ({ to, studentName, indexNumber, otp }: OtpMail & { studentName: string; indexNumber: string }) =>
  tryDelivery(to, renderTvtiEmail(`[TVTI Verification] Certificate Security Code: ${otp} for Registration ${indexNumber}`, 'Certificate Verification', [
    `Dear ${studentName},`, `Registration Number: ${indexNumber}\nVerification Code: ${otp}`,
    'This code expires in 10 minutes. Keep it private.',
  ].join('\n\n')));
