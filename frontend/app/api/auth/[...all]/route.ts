import "server-only";
import { kakaoOptions } from "@/lib/server/auth-kakao";
import { getAuth } from "@/lib/server/auth";
import { handleAuth, authError } from "@/lib/server/auth-handler";
import { resetEmailConfigured, verificationEmailConfigured } from "@/lib/server/auth-email";
import { localVerificationMailEnabled } from "@/lib/server/auth-local-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function dispatch(request: Request) {
  try {
    return await handleAuth(request, await getAuth(), {
      baseURL: process.env.BETTER_AUTH_URL!, emailReady: verificationEmailConfigured(),
      resetMailReady: resetEmailConfigured(),
      localMail: localVerificationMailEnabled(), kakaoReady: Boolean(kakaoOptions()),
    });
  } catch (error) {
    let reason = "unknown";
    if (process.env.AUTH_ENABLED !== "true") reason = "auth_disabled";
    else if (!process.env.AUTH_DATABASE_URL || !process.env.BETTER_AUTH_URL || !process.env.BETTER_AUTH_SECRET) reason = "config_missing";
    else if (error instanceof Error) {
      const known: Record<string, string> = {
        "Production database requires verified TLS": "db_tls_required",
        "Runtime database privileges rejected": "db_privileges_rejected",
        "Invalid runtime database role": "config_missing",
        "Production authentication requires HTTPS": "config_missing",
      };
      const code = "code" in error ? String(error.code) : "";
      reason = known[error.message] ?? (["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "28P01", "3D000"].includes(code) ? "db_unreachable" : "unknown");
    }
    console.error(reason);
    return authError(503, "AUTH_SERVICE_UNAVAILABLE", "인증 서버를 준비하고 있습니다. 잠시 후 다시 시도해 주세요.");
  }
}
export const GET = dispatch;
export const POST = dispatch;
