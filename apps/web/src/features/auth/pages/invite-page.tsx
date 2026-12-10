"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthAlert } from "../components/auth-alert";
import { AuthLayout } from "../components/auth-layout";
import { PasswordInput } from "../components/password-input";
import { AUTH_MESSAGES, AuthFlowError } from "../auth-errors";
import { useAuth } from "../use-auth";
import {
  firstFieldError,
  validateConfirmPassword,
  validateFullName,
  validateNewPassword,
  type FieldErrors,
} from "../validation";

type TokenState = "checking" | "ready" | "invalid";

function metadataName(metadata: Record<string, unknown> | undefined): string {
  const value = metadata?.full_name;
  return typeof value === "string" ? value : "";
}

export function InvitePage() {
  const { acceptInvite, ensureRecoverySession, session, user } = useAuth();
  const router = useRouter();
  const [tokenState, setTokenState] = useState<TokenState>("checking");
  const [fullNameOverride, setFullNameOverride] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailedName = metadataName(session?.user.user_metadata);
  const email = user?.email ?? session?.user.email ?? "";
  const suggestedName = user?.full_name || emailedName;
  const fullName = fullNameOverride ?? suggestedName;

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
      fullName: validateFullName(fullName),
      password: validateNewPassword(password),
      confirmPassword: validateConfirmPassword(confirmPassword, password),
    };

    setErrors(nextErrors);
    setFormError(null);

    const firstInvalid = firstFieldError(nextErrors);

    if (firstInvalid) {
      document.getElementById(`invite-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);

    try {
      await acceptInvite(fullName, password);
      router.replace("/?welcome=1");
      router.refresh();
    } catch (error) {
      setFormError(error instanceof AuthFlowError ? error.message : AUTH_MESSAGES.generic);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="mb-5 flex flex-col gap-1">
        <h1 className="text-display text-ink">Set up your account</h1>
        <p className="text-body text-ink-muted">
          Choose a password to finish accepting your invite.
        </p>
      </div>

      {tokenState === "checking" ? (
        <p aria-live="polite" className="text-small text-ink-muted">
          Checking your invite…
        </p>
      ) : tokenState === "invalid" ? (
        <div className="flex flex-col gap-4">
          <AuthAlert>This invite is no longer valid. Ask the owner to resend it.</AuthAlert>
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
        >
          {formError ? <AuthAlert>{formError}</AuthAlert> : null}

          {email ? (
            <Input id="invite-email" label="Email" readOnly type="email" value={email} />
          ) : null}

          <Input
            autoComplete="name"
            autoFocus
            disabled={submitting}
            error={errors.fullName}
            id="invite-fullName"
            label="Full name"
            maxLength={120}
            onChange={(event) => {
              setFullNameOverride(event.target.value);
              setErrors((current) => ({ ...current, fullName: undefined }));
            }}
            required
            value={fullName}
          />

          <PasswordInput
            autoComplete="new-password"
            disabled={submitting}
            error={errors.password}
            hint="At least 8 characters."
            id="invite-password"
            label="Password"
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
            id="invite-confirmPassword"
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
            Accept invite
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
