"use client";

import type { Member } from "./types.ts";

export const AUTH_CHANGED_EVENT = "sunny:auth-changed";
export class AuthError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
export function authErrorMessage(error: unknown): string {
  return error instanceof AuthError ? error.message : "연결을 확인하고 다시 시도해 주세요.";
}
const messages: Record<string, string> = {
  KAKAO_UNAVAILABLE: "카카오 로그인을 준비하고 있습니다. 이메일 로그인을 이용해 주세요.",
  EMAIL_NOT_VERIFIED: "이메일 인증을 먼저 완료해 주세요.",
  INVALID_EMAIL_OR_PASSWORD: "이메일 또는 비밀번호를 확인해 주세요.",
  INVALID_SIGNUP_INPUT: "이메일·별명·비밀번호 입력을 확인해 주세요.",
  AUTH_EMAIL_UNAVAILABLE: "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.",
  AUTH_SERVICE_UNAVAILABLE: "인증 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  ORIGIN_NOT_ALLOWED: "현재 사이트 주소에서는 인증할 수 없습니다. 안내받은 주소로 접속해 주세요.",
  AUTH_ENDPOINT_NOT_AVAILABLE: "이 기능은 아직 열리지 않았습니다. 잠시 후 다시 시도해 주세요.",
  INVALID_AUTH_REQUEST: "요청 형식을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.",
  INVALID_TOKEN: "재설정 링크가 유효하지 않거나 만료됐습니다. 새 링크를 받아 주세요.",
  INVALID_RESET_PASSWORD: "비밀번호는 8자 이상, 영문과 숫자를 함께 넣어 주세요.",
};
async function request(path: string, body?: Record<string, unknown>) {
  const response = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store",
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.error?.code === "string" ? data.error.code : "AUTH_REQUEST_FAILED";
    throw new AuthError(code, response.status === 429 ? "요청이 많습니다. 잠시 기다린 뒤 다시 시도해 주세요."
      : messages[code] ?? "요청을 완료하지 못했습니다. 입력을 확인하거나 잠시 후 다시 시도해 주세요.");
  }
  return data;
}
function member(data: unknown): Member | null {
  const user = (data as { user?: { isAnonymous?: boolean; email?: unknown; nickname?: unknown } } | null)?.user;
  if (!user || user.isAnonymous === true) return null;
  if (user.isAnonymous !== false || typeof user.email !== "string" || typeof user.nickname !== "string") {
    throw new AuthError("INVALID_AUTH_RESPONSE", "회원 정보를 확인하지 못했습니다. 다시 시도해 주세요.");
  }
  return { email: user.email, nickname: user.nickname };
}
function changed() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}
/** 인증은 상품/CMS mock 모드와 무관하게 서버 DB 세션만 사용한다. */
export async function getMember(): Promise<Member | null> {
  return member(await request("get-session"));
}
export async function signIn(email: string, password: string): Promise<Member> {
  const result = member(await request("sign-in/email", { email: email.trim(), password }));
  if (!result) throw new AuthError("INVALID_AUTH_RESPONSE", "회원 정보를 확인하지 못했습니다.");
  changed(); return result;
}
export async function signUp(email: string, nickname: string, password: string): Promise<{ verificationPending: true; verificationDelivery?: "local" }> {
  const result = await request("sign-up/email", { email: email.trim(), name: nickname.trim(), password });
  if (result?.verificationPending !== true) throw new AuthError("INVALID_AUTH_RESPONSE", "가입 결과를 확인하지 못했습니다.");
  return { verificationPending: true, ...(result.verificationDelivery === "local" ? { verificationDelivery: "local" as const } : {}) };
}
export async function resendVerification(email: string): Promise<void> {
  await request("send-verification-email", { email: email.trim() });
}
export async function signOut(): Promise<void> {
  await request("sign-out", {}); changed();
}
/** 계정 존재 여부와 무관하게 서버가 같은 응답을 주므로 결과를 구분하지 않는다. (계약 #112) */
export async function requestPasswordReset(email: string): Promise<void> {
  await request("request-password-reset", { email: email.trim() });
}
/** 토큰은 JSON 본문으로만 보낸다. 성공하면 서버가 기존 세션을 모두 폐기한다. */
export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const result = await request("reset-password", { token, newPassword });
  if (result?.success !== true) throw new AuthError("INVALID_AUTH_RESPONSE", "비밀번호 변경 결과를 확인하지 못했습니다. 다시 시도해 주세요.");
}

/** Only redirect to the server-approved Kakao authorization endpoint. */
export async function signInWithKakao(): Promise<string> {
  const data = await request("sign-in/social", { provider: "kakao" });
  let url: URL;
  try { url = new URL(data?.url); } catch { throw new AuthError("INVALID_AUTH_RESPONSE", "카카오 로그인 주소를 확인하지 못했습니다."); }
  if (url.origin !== "https://kauth.kakao.com" || url.pathname !== "/oauth/authorize") throw new AuthError("INVALID_AUTH_RESPONSE", "카카오 로그인 주소를 확인하지 못했습니다.");
  return url.href;
}

export type SessionIdentity = { userId: string; isAnonymous: boolean };
function sessionIdentity(data: unknown): SessionIdentity | null {
  if(data===null)return null;
  const user=(data as {user?:{id?:unknown;isAnonymous?:unknown}})?.user;
  if(!user || typeof user.id!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)
    || typeof user.isAnonymous!=="boolean")throw new AuthError("INVALID_AUTH_RESPONSE","세션을 확인하지 못했습니다.");
  return {userId:user.id.toLowerCase(),isAnonymous:user.isAnonymous};
}
export async function getSessionIdentity():Promise<SessionIdentity|null>{return sessionIdentity(await request("get-session"));}
/** Call only from an explicit guest action; protected APIs never auto-create guests. */
export async function startGuestSession():Promise<SessionIdentity>{
  const identity=sessionIdentity(await request("sign-in/anonymous",{}));
  if(!identity)throw new AuthError("INVALID_AUTH_RESPONSE","게스트 세션을 확인하지 못했습니다.");
  changed();return identity;
}
