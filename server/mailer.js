// server/mailer.js
// Sends the password reset email through Brevo (HTTPS API).
// The key and the sender are read from .env (BREVO_API_KEY, BREVO_SENDER_EMAIL).
// Never throws: returns true when the email was accepted, false otherwise.

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

async function sendResetEmail(toEmail, resetLink) {
  try {
    const apiKey = process.env.BREVO_API_KEY;
    const senderEmail = process.env.BREVO_SENDER_EMAIL;

    if (!apiKey || !senderEmail) {
      console.error('BREVO_API_KEY or BREVO_SENDER_EMAIL is missing. Email not sent.');
      return false;
    }

    const response = await fetch(BREVO_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: { name: 'Finora', email: senderEmail },
        to: [{ email: toEmail }],
        subject: 'Reset your Finora password',
        htmlContent:
          '<p>Hello,</p>' +
          '<p>We got a request to reset your Finora password. ' +
          'Click the button below to choose a new password. ' +
          'This link works for 1 hour.</p>' +
          `<p><a href="${resetLink}" style="background:#5145b8;color:#ffffff;` +
          'padding:12px 20px;border-radius:8px;text-decoration:none;' +
          'display:inline-block;">Reset password</a></p>' +
          '<p>If you did not ask for this, you can ignore this email. ' +
          'Your password will not change.</p>',
        textContent:
          'We got a request to reset your Finora password. ' +
          `Open this link to choose a new password (valid for 1 hour): ${resetLink}\n\n` +
          'If you did not ask for this, ignore this email.',
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.error('Brevo send failed:', response.status, text.slice(0, 200));
      return false;
    }

    return true;
  } catch (error) {
    console.error('Brevo request failed:', error && error.message);
    return false;
  }
}

export { sendResetEmail };