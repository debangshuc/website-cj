const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface FieldErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
  fullName?: string;
}

export function validateEmail(value: string): string | undefined {
  const email = value.trim();

  if (email.length === 0) {
    return "Enter your email address.";
  }

  if (email.length > 254) {
    return "Email must be 254 characters or fewer.";
  }

  if (!EMAIL_PATTERN.test(email)) {
    return "Enter a valid email address.";
  }

  return undefined;
}

export function validateLoginPassword(value: string): string | undefined {
  if (value.length === 0) {
    return "Enter your password.";
  }

  if (value.length > 128) {
    return "Password must be 128 characters or fewer.";
  }

  return undefined;
}

export function validateNewPassword(value: string): string | undefined {
  if (value.length === 0) {
    return "Enter a new password.";
  }

  if (value.length < 8) {
    return "Use at least 8 characters.";
  }

  if (value.length > 128) {
    return "Password must be 128 characters or fewer.";
  }

  return undefined;
}

export function validateConfirmPassword(value: string, password: string): string | undefined {
  if (value.length === 0) {
    return "Confirm your new password.";
  }

  if (value !== password) {
    return "Passwords do not match.";
  }

  return undefined;
}

export function validateFullName(value: string): string | undefined {
  const name = value.trim();

  if (name.length === 0) {
    return "Enter your full name.";
  }

  if (name.length < 2) {
    return "Full name must be at least 2 characters.";
  }

  if (name.length > 120) {
    return "Full name must be 120 characters or fewer.";
  }

  return undefined;
}

export function firstFieldError(errors: FieldErrors): keyof FieldErrors | undefined {
  return (["email", "password", "confirmPassword", "fullName"] as const).find(
    (field) => errors[field] !== undefined,
  );
}
