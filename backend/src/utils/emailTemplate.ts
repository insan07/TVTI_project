const institute = 'Twintec Vocational Training Institute';
const hotline = '+94765380715';
const email = 'twintec.official@gmail.com';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));

export function renderTvtiEmail(subject: string, title: string, body: string) {
  const paragraphs = body.split(/\n{2,}/).map(paragraph =>
    `<p style="margin:0 0 16px;color:#334155;line-height:1.6;overflow-wrap:anywhere;">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`).join('');
  return {
    subject,
    text: `${institute}\n${title}\n\n${body}\n\nNeed help? Contact TVTI.\nHotline: ${hotline}\nEmail: ${email}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;">
<tr><td style="background:#0f172a;color:#ffffff;padding:22px 24px;border-bottom:4px solid #ea580c;"><strong>${institute}</strong></td></tr>
<tr><td style="padding:24px 24px 8px;"><h1 style="font-size:22px;line-height:1.3;margin:0 0 16px;">${escapeHtml(title)}</h1>${paragraphs}</td></tr>
<tr><td style="padding:18px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#475569;font-size:14px;line-height:1.6;">
<strong>Need help? Contact TVTI.</strong><br>Hotline: <a href="tel:${hotline}" style="color:#9a3412;">${hotline}</a><br>Email: <a href="mailto:${email}" style="color:#9a3412;">${email}</a></td></tr>
</table></td></tr></table></body></html>`,
  };
}
