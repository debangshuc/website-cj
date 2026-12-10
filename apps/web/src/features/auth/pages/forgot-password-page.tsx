"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthAlert } from "../components/auth-alert";
import { AuthLayout } from "../components/auth-layout";
import { AUTH_MESSAGES, AuthFlowError } from "../auth-errors";
import { useAuth } from "../use-auth";
import { validateEmail, type FieldErrors } from "../validation";

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const emailError = validateEmail(email);
    setErrors({ email: emailError });
    setFormError(null);

    if (emailError) {
      document.getElementById("forgot-email")?.focus();
      return;
    }

    setSubmitting(true);

    try {
      await requestPasswordReset(email);
      setSubmitted(true);
    } catch (error) {
      setFormError(error instanceof AuthFlowError ? error.message : AUTH_MESSAGES.generic);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="mb-5 flex flex-col gap-1">
        <h1 className="text-display text-ink">Forgot password</h1>
        <p className="text-body text-ink-muted">
          Enter your email and we&apos;ll send a reset link if an account exists.
        </p>
      </div>

      {submitted ? (
        <div className="flex flex-col gap-4">
          <AuthAlert tone="success">
            If an account exists for that email, a reset link is on its way.
          </AuthAlert>
          <Button asChild className="w-full" size="lg" variant="secondary">
            <Link href="/login">Back to sign in</Link>
          </Button>
        </div>
      ) : (
        <form
          aria-busy={submitting || undefined}
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleSubmit}
          ref={formRef}
        >
          {formError ? (
            <div className="flex flex-col gap-2">
              <AuthAlert>{formError}</AuthAlert>
              {formError === AUTH_MESSAGES.network ? (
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

          <Input
            autoComplete="email"
            autoFocus
            disabled={submitting}
            error={errors.email}
            id="forgot-email"
            inputMode="email"
            label="Email"
            maxLength={254}
            onChange={(event) => {
              setEmail(event.target.value);
              setErrors({ email: undefined });
            }}
            required
            type="email"
            value={email}
          />

          <Button className="mt-1 w-full" loading={submitting} size="lg" type="submit">
            Send reset link
          </Button>

          <div className="text-center">
            <Link
              className="text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
              href="/login"
            >
              Back to sign in
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
