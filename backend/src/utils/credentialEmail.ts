import { renderTvtiEmail } from './emailTemplate';

export type CredentialMail = {
  to: string; name: string; registrationNumber: string; temporaryPassword: string;
  role?: 'student' | 'instructor'; expiresAt?: Date | string;
};

export function renderCredentialEmail(options: CredentialMail) {
  const role = options.role === 'instructor' ? 'Instructor' : 'Student';
  const expiry = options.expiresAt
    ? new Date(options.expiresAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short' }) + ' (Sri Lanka time)'
    : '7 days from issue';

  return renderTvtiEmail(`TVTI ${role} Account — Registration Number & Temporary Sign-in Details`, `${role} Account Sign-in Details`, [
    `Dear ${options.name},`,
    `Your ${role.toLowerCase()} account is ready.`,
    `Registration Number: ${options.registrationNumber}\nRegistered Email: ${options.to}`,
    { label: 'Temporary Password', value: options.temporaryPassword, copyHint: 'Select or press and hold the password, then choose Copy.' },
    `Valid until: ${expiry}`,
    'Use your registration number or registered email to sign in. You must set a permanent password at your first login. If this is a replacement credentials email, previous temporary passwords no longer work.',
    'Please keep these details private.',
  ]);
}
