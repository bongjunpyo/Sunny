import "server-only";
import type { VerificationMailer } from "./auth-core.ts";
import { localVerificationMailEnabled, saveLocalVerificationMail } from "./auth-local-mail.ts";

export function verificationEmailConfigured() {
  return localVerificationMailEnabled() || resetEmailConfigured();
}
export function resetEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.AUTH_EMAIL_FROM?.trim());
}
export const sendVerificationEmail: VerificationMailer = async ({ email, url }) => {
  const verificationURL = new URL(url);
  if (localVerificationMailEnabled()) return saveLocalVerificationMail({ email, url: verificationURL.href });
  await sendResendEmail(email, "Sunny 이메일 인증",
    `아래 링크에서 이메일 인증을 완료해 주세요. 링크는 24시간 유효합니다.\n${verificationURL.href}`);
};
export const sendPasswordResetEmail: VerificationMailer = async ({ email, url }) => {
  await sendResendEmail(email, "Sunny 비밀번호 재설정",
    `아래 링크에서 새 비밀번호를 설정해 주세요. 링크는 1시간 동안 한 번만 사용할 수 있습니다.\n${url}`);
};

async function sendResendEmail(email: string, subject: string, text: string) {
  if (!resetEmailConfigured()) throw new Error("Auth email is not configured");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.AUTH_EMAIL_FROM, to: [email], subject, text }),
  });
  if (!response.ok) throw new Error("Auth email delivery failed");
}
