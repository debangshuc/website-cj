"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sanitizeReturnTo } from "@/lib/auth/return-to";
import { useWindowSearch } from "@/lib/use-window-search";
import { AuthAlert } from "../components/auth-alert";
import { AuthLayout } from "../components/auth-layout";
import { PasswordInput } from "../components/password-input";
import { AUTH_MESSAGES, AuthFlowError, type AuthErrorCode } from "../auth-errors";
import { useAuth } from "../use-auth";
import {
  firstFieldError,
  validateEmail,
  validateLoginPassword,
  type FieldErrors,
} from "../validation";

const REASON_MESSAGES: Record<string, string> = {
  expired: AUTH_MESSAGES.session,
  inactive: AUTH_MESSAGES.inactive,
  "profile-missing": "Your profile is missing. Contact the owner.",
};

export function LoginPage() {
  const { status, signIn } = useAuth();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AuthErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const search = useWindowSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const returnTo = useMemo(() => sanitizeReturnTo(params.get("returnTo")), [params]);
  const notice = useMemo(() => {
    const reason = params.get("reason");
    return reason ? (REASON_MESSAGES[reason] ?? null) : null;
  }, [params]);

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(returnTo);
      router.refresh();
    }
  }, [returnTo, router, status]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: FieldErrors = {
      email: validateEmail(email),
      password: validateLoginPassword(password),
    };

    setErrors(nextErrors);
    setFormError(null);
    setErrorCode(null);

    const firstInvalid = firstFieldError(nextErrors);

    if (firstInvalid) {
      document.getElementById(`login-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);

    try {
      await signIn(email, password);
      // The authenticated effect above handles navigation to `returnTo`.
    } catch (error) {
      if (error instanceof AuthFlowError) {
        setErrorCode(error.code);
        setFormError(error.message);
      } else {
        setErrorCode("UNKNOWN");
        setFormError(AUTH_MESSAGES.generic);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="mb-5 flex flex-col gap-1">
        <h1 className="text-display text-ink">Sign in</h1>
        <p className="text-body text-ink-muted">Sign in to continue.</p>
      </div>

      {notice ? (
        <AuthAlert className="mb-4" tone="info">
          {notice}
        </AuthAlert>
      ) : null}

      {formError ? (
        <div className="mb-4 flex flex-col gap-2">
          <AuthAlert>{formError}</AuthAlert>
          {errorCode === "NETWORK" ? (
            <Button
              className="self-start"
              onClick={() => formRef.current?.requestSubmit()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      <form
        aria-busy={submitting || undefined}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={handleSubmit}
        ref={formRef}
      >
        <Input
          autoComplete="email"
          autoFocus
          disabled={submitting}
          error={errors.email}
          id="login-email"
          inputMode="email"
          label="Email"
          maxLength={254}
          onChange={(event) => {
            setEmail(event.target.value);
            setErrors((current) => ({ ...current, email: undefined }));
          }}
          required
          type="email"
          value={email}
        />

        <PasswordInput
          autoComplete="current-password"
          disabled={submitting}
          error={errors.password}
          id="login-password"
          label="Password"
          maxLength={128}
          onChange={(event) => {
            setPassword(event.target.value);
            setErrors((current) => ({ ...current, password: undefined }));
          }}
          required
          value={password}
        />

        <Button className="mt-1 w-full" loading={submitting} size="lg" type="submit">
          Sign in
        </Button>
      </form>

      <div className="mt-4 text-center">
        <Link
          className="text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
          href="/forgot-password"
        >
          Forgot password?
        </Link>
      </div>
    </AuthLayout>
  );
}
