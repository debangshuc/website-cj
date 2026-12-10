"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { AuthAlert } from "../components/auth-alert";
import { AuthLayout } from "../components/auth-layout";
import { PasswordInput } from "../components/password-input";
import { AUTH_MESSAGES, AuthFlowError } from "../auth-errors";
import { useAuth } from "../use-auth";
import {
  firstFieldError,
  validateConfirmPassword,
  validateNewPassword,
  type FieldErrors,
} from "../validation";

type TokenState = "checking" | "ready" | "invalid";

export function ResetPasswordPage() {
  const { ensureRecoverySession, updatePassword, signOut } = useAuth();
  const [tokenState, setTokenState] = useState<TokenState>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;

    void ensureRecoverySession()
      .then((valid) => {
        if (active) {
          setTokenState(valid ? "ready" : "invalid");
        }
      })
      .catch(() => {
        if (active) {
          setTokenState("invalid");
        }
      });

    return () => {
      active = false;
    };
  }, [ensureRecoverySession]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: FieldErrors = {
      password: validateNewPassword(password),
      confirmPassword: validateConfirmPassword(confirmPassword, password),
    };

    setErrors(nextErrors);
    setFormError(null);

    const firstInvalid = firstFieldError(nextErrors);

    if (firstInvalid) {
      document.getElementById(`reset-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);

    try {
      await updatePassword(password);
      await signOut();
      setDone(true);
    } catch (error) {
      if (error instanceof AuthFlowError && error.code === "WEAK_PASSWORD") {
        setErrors({ password: error.message });
        document.getElementById("reset-password")?.focus();
      } else {
        setFormError(error instanceof AuthFlowError ? error.message : AUTH_MESSAGES.generic);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="mb-5 flex flex-col gap-1">
        <h1 className="text-display text-ink">Reset password</h1>
        <p className="text-body text-ink-muted">Choose a new password for your account.</p>
      </div>

      {done ? (
        <div className="flex flex-col gap-4">
          <AuthAlert tone="success">Password updated. Sign in with your new password.</AuthAlert>
          <Button asChild className="w-full" size="lg">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </div>
      ) : tokenState === "checking" ? (
        <p aria-live="polite" className="text-small text-ink-muted">
          Checking your reset link…
        </p>
      ) : tokenState === "invalid" ? (
        <div className="flex flex-col gap-4">
          <AuthAlert>This reset link is invalid or has expired.</AuthAlert>
          <Button asChild className="w-full" size="lg" variant="secondary">
            <Link href="/forgot-password">Request a new link</Link>
          </Button>
        </div>
      ) : (
        <form
          aria-busy={submitting || undefined}
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleSubmit}
        >
          {formError ? <AuthAlert>{formError}</AuthAlert> : null}

          <PasswordInput
            autoComplete="new-password"
            autoFocus
            disabled={submitting}
            error={errors.password}
            hint="At least 8 characters."
            id="reset-password"
            label="New password"
            maxLength={128}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((current) => ({ ...current, password: undefined }));
            }}
            required
            value={password}
          />

          <PasswordInput
            autoComplete="new-password"
            disabled={submitting}
            error={errors.confirmPassword}
            id="reset-confirmPassword"
            label="Confirm password"
            maxLength={128}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setErrors((current) => ({ ...current, confirmPassword: undefined }));
            }}
            required
            value={confirmPassword}
          />

          <Button className="mt-1 w-full" loading={submitting} size="lg" type="submit">
            Update password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
