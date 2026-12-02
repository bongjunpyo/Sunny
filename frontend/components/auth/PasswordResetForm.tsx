"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { requestPasswordReset, resetPassword, AuthError, authErrorMessage } from "../../lib/auth.ts";
import { resetTokenFromHash } from "../../lib/auth-flow.ts";
import { validateEmail, validatePassword } from "../../lib/validate.ts";
import { Field } from "./Field.tsx";
import styles from "./auth.module.css";

/** 서버 응답 문구를 그대로 표시하지 않고 화면이 고정 문구를 쓴다. (계약 #112 — 계정 존재 여부를 드러내지 않는다) */
const REQUESTED_NOTICE = "비밀번호 재설정이 가능한 계정이면 안내 메일을 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요. 링크는 1시간 동안 한 번만 쓸 수 있습니다.";

/** /forgot-password — 가입한 이메일로 재설정 링크를 요청한다. */
export function RequestPasswordResetForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next = validateEmail(email);
    setError(next);
    if (next) return;
    setBusy(true); setFormError(null);
    try { await requestPasswordReset(email); setSent(true); }
    catch (error) { setFormError(authErrorMessage(error)); }
    finally { setBusy(false); }
  }

  if (sent) {
    return (
      <div>
        <p role="status">{REQUESTED_NOTICE}</p>
        <button className={styles.ghost} type="button" onClick={() => setSent(false)}>다른 이메일로 다시 요청</button>
        <p className={styles.links}>
          <Link href="/login">로그인</Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      {formError ? <p className={styles.formError} role="alert">{formError}</p> : null}
      <Field
        label="가입한 이메일"
        type="email"
        value={email}
        onChange={setEmail}
        error={error}
        autoComplete="email"
        placeholder="demo@example.com"
      />
      <button className={styles.submit} type="submit" disabled={busy}>
        {busy ? "보내는 중…" : "재설정 메일 받기"}
      </button>
      <p className={styles.links}>
        <Link href="/login">로그인</Link>
        <span aria-hidden="true">·</span>
        <Link href="/signup">회원가입</Link>
      </p>
    </form>
  );
}

/** /reset-password — 메일 링크의 #token을 메모리로 옮기고 주소창에서 지운 뒤, 새 비밀번호를 JSON 본문으로만 보낸다. */
export function ResetPasswordForm() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string | null; confirm?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const found = resetTokenFromHash(window.location.hash);
    if (found) setToken(found);
    // 토큰은 state에만 둔다. 주소창·방문 기록·referrer에 남지 않게 fragment를 지운다.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setChecked(true);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    const next = { password: validatePassword(password), confirm: password === confirm ? null : "두 비밀번호가 같지 않습니다." };
    setErrors(next);
    if (next.password || next.confirm) return;
    setBusy(true); setFormError(null);
    try {
      await resetPassword(token, password);
      setPassword(""); setConfirm("");
      router.push("/login?auth=password-reset");
    } catch (error) {
      if (error instanceof AuthError && error.code === "INVALID_TOKEN") setExpired(true);
      else setFormError(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (!checked) return <p role="status">링크를 확인하는 중…</p>;

  if (!token || expired) {
    return (
      <div>
        <p className={styles.formError} role="alert">
          {expired ? "재설정 링크가 유효하지 않거나 만료됐습니다. 링크는 1시간 동안 한 번만 쓸 수 있습니다." : "재설정 링크가 올바르지 않습니다. 메일에 있는 링크를 그대로 열어 주세요."}
        </p>
        <p className={styles.links}>
          <Link href="/forgot-password">새 링크 받기</Link>
          <span aria-hidden="true">·</span>
          <Link href="/login">로그인</Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      {formError ? <p className={styles.formError} role="alert">{formError}</p> : null}
      <Field
        label="새 비밀번호 · 8자 이상, 영문과 숫자"
        type="password"
        value={password}
        onChange={setPassword}
        error={errors.password}
        autoComplete="new-password"
      />
      <Field
        label="새 비밀번호 확인"
        type="password"
        value={confirm}
        onChange={setConfirm}
        error={errors.confirm}
        autoComplete="new-password"
      />
      <button className={styles.submit} type="submit" disabled={busy}>
        {busy ? "변경 중…" : "비밀번호 변경"}
      </button>
      <p className={styles.links}>
        <Link href="/forgot-password">새 링크 받기</Link>
      </p>
    </form>
  );
}

/** 마이페이지 — 로그인한 이메일로 재설정 메일을 요청한다. 계약에 로그인 상태의 변경 API가 없어 재설정 흐름을 그대로 쓴다. */
export function PasswordChangeRequest({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  if (state === "sent") {
    return <p role="status">{email} 로 비밀번호 변경 메일을 보냈습니다. 새 비밀번호를 설정하면 모든 기기에서 다시 로그인합니다.</p>;
  }
  return (
    <div>
      {error ? <p className={styles.formError} role="alert">{error}</p> : null}
      <button
        className={styles.ghost}
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy"); setError(null);
          try { await requestPasswordReset(email); setState("sent"); }
          catch (error) { setError(authErrorMessage(error)); setState("idle"); }
        }}
      >
        {state === "busy" ? "보내는 중…" : "비밀번호 변경 메일 받기"}
      </button>
    </div>
  );
}
