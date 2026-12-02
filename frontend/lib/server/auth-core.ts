import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { anonymous } from "better-auth/plugins";
import type { Pool } from "pg";
import type { KakaoOptions } from "better-auth/social-providers";
import { PASSWORD_MIN } from "../validate.ts";

export type VerificationMailer = (message: { email: string; url: string }) => Promise<void>;
const deliveryState = new AsyncLocalStorage<{ failed: boolean }>();

/** Better Auth 1.7.10 swallows some mail errors; retain only a request-local flag. */
export async function withVerificationDelivery<T>(operation: () => Promise<T>) {
  const state = { failed: false };
  const response = await deliveryState.run(state, operation);
  return { response, deliveryFailed: state.failed };
}

export function createAuth(pool: Pool, config: {
  baseURL: string;
  secret: string;
  mailer: VerificationMailer;
  resetMailer?: VerificationMailer;
  deferResetMail?: (deliver: () => Promise<void>) => void;
  kakao?: KakaoOptions;
}) {
  const origin = new URL(config.baseURL).origin;
  const base = new URL(origin);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))) {
    throw new Error("Authentication requires HTTPS outside loopback development");
  }
  if (config.secret.length < 32) throw new Error("Authentication secret is too short");
  const resetMailer = config.resetMailer;
  return betterAuth({
    appName: "Sunny", baseURL: origin, basePath: "/api/auth", secret: config.secret,
    database: pool, trustedOrigins: [origin], logger: { disabled: true },
    emailAndPassword: { enabled: true, requireEmailVerification: true, autoSignIn: false,
      minPasswordLength: PASSWORD_MIN, maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600, revokeSessionsOnPasswordReset: true,
      ...(resetMailer && { sendResetPassword: async ({ user, token }) => {
        const target = new URL("/reset-password", origin);
        target.hash = new URLSearchParams({ token }).toString();
        const deliver = async () => {
          try { await resetMailer({ email: user.email, url: target.href }); }
          catch { console.error("password_reset_email_delivery_failed"); }
        };
        // Keep the public response independent of the recipient's delivery result.
        if (config.deferResetMail) config.deferResetMail(deliver);
        else await deliver();
      } }) },
    emailVerification: { sendOnSignUp: true, sendOnSignIn: false, expiresIn: 86400,
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ user, url }) => {
        const target = new URL(url); target.searchParams.set("callbackURL", "/login");
        try { await config.mailer({ email: user.email, url: target.href }); }
        catch {
          const state = deliveryState.getStore();
          if (state) state.failed = true;
          // Never forward the provider exception, recipient or verification URL.
          throw new APIError("SERVICE_UNAVAILABLE", { code: "AUTH_EMAIL_UNAVAILABLE", message: "Verification email delivery failed" });
        }
      } },
    hooks: { before: createAuthMiddleware(async (ctx) => {
      const adapter = ctx.context.internalAdapter;
      if (ctx.path === "/request-password-reset" && typeof ctx.body?.email === "string") {
        const member = await adapter.findUserByEmail(ctx.body.email, { includeAccounts: true });
        if (member && (("isAnonymous" in member.user && member.user.isAnonymous === true) ||
            !member.accounts.some(account => account.providerId === "credential" && account.password))) {
          return ctx.json({ status: true });
        }
      }
      if (ctx.path === "/reset-password") {
        // Better Auth can create a credential account during a reset. Sunny only updates an existing one.
        const token = ctx.body?.token;
        const reset = resetMailer && typeof token === "string"
          ? await adapter.findVerificationValue(`reset-password:${token}`) : null;
        const credential = reset && await adapter.findCredentialAccount(reset.value);
        if (!credential?.password) throw new APIError("BAD_REQUEST", { code: "INVALID_TOKEN", message: "Invalid reset token" });
      }
    }) },
    socialProviders: config.kakao ? { kakao: config.kakao } : {},
    onAPIError: { errorURL: `${origin}/login` },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true, storeStateStrategy: "database" },
    session: { expiresIn: 604800, updateAge: 86400, cookieCache: { enabled: false } },
    advanced: { database: { generateId: "uuid" }, cookiePrefix: "sunny",
      useSecureCookies: origin.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" } },
    rateLimit: { enabled: true, window: 60, max: 30, storage: "memory",
      customRules: { "/sign-in/email": { window: 60, max: 10 },
        "/sign-in/anonymous": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/sign-in/social": { window: 60, max: 5 },
        "/send-verification-email": { window: 60, max: 3 },
        "/request-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 } } },
    plugins: [anonymous({ disableDeleteAnonymousUser: true })],
  });
}
export type SunnyAuth = ReturnType<typeof createAuth>;
