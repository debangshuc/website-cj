import { DUPLICATE_PAYMENT_METHOD_MESSAGE } from "./errors";
import type { PaymentMethod } from "./types";

export const BUSINESS_NAME_MIN = 2;
export const BUSINESS_NAME_MAX = 120;
export const ADDRESS_MAX = 300;
export const PHONE_MAX = 30;
export const EMAIL_MAX = 254;
export const THRESHOLD_MIN = 0;
export const THRESHOLD_MAX = 100_000;
export const RECEIPT_FOOTER_MAX = 300;
export const PAYMENT_NAME_MAX = 40;

const PHONE_PATTERN = /^[0-9+()\-\s]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BusinessValues {
  business_name: string;
  address: string;
  phone: string;
  email: string;
}

export type BusinessField = keyof BusinessValues;
export type FieldErrors = Partial<Record<BusinessField, string>>;

export function validateBusiness(values: BusinessValues): FieldErrors {
  const errors: FieldErrors = {};
  const name = values.business_name.trim();
  const address = values.address.trim();
  const phone = values.phone.trim();
  const email = values.email.trim();

  if (name.length < BUSINESS_NAME_MIN || name.length > BUSINESS_NAME_MAX) {
    errors.business_name = "Enter a business name between 2 and 120 characters.";
  }

  if (address.length > ADDRESS_MAX) {
    errors.address = "Keep the address to 300 characters or fewer.";
  }

  if (phone.length > PHONE_MAX) {
    errors.phone = "Keep the phone number to 30 characters or fewer.";
  } else if (phone.length > 0 && !PHONE_PATTERN.test(phone)) {
    errors.phone = "Use digits, spaces, +, - and parentheses only.";
  }

  if (email.length > EMAIL_MAX) {
    errors.email = "Keep the email to 254 characters or fewer.";
  } else if (email.length > 0 && !EMAIL_PATTERN.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  return errors;
}

/** The inventory field is kept as text so an empty value can show an error. */
export function validateThreshold(raw: string): string | null {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return "Enter a whole number between 0 and 100000.";
  }

  if (!/^\d+$/.test(trimmed)) {
    return "Enter a whole number between 0 and 100000.";
  }

  const value = Number(trimmed);

  if (!Number.isInteger(value) || value < THRESHOLD_MIN || value > THRESHOLD_MAX) {
    return "Enter a whole number between 0 and 100000.";
  }

  return null;
}

export function validateReceiptFooter(value: string): string | null {
  return value.length > RECEIPT_FOOTER_MAX
    ? "Keep the receipt footer to 300 characters or fewer."
    : null;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function validatePaymentName(
  name: string,
  methods: PaymentMethod[],
  excludeId?: string,
): string | null {
  const trimmed = name.trim();

  if (trimmed.length === 0) {
    return "Enter a payment method name.";
  }

  if (trimmed.length > PAYMENT_NAME_MAX) {
    return "Keep the name to 40 characters or fewer.";
  }

  const duplicate = methods.some(
    (method) => method.id !== excludeId && sameName(method.name, trimmed),
  );

  return duplicate ? DUPLICATE_PAYMENT_METHOD_MESSAGE : null;
}

export function normaliseBusinessValues(values: BusinessValues) {
  const address = values.address.trim();
  const phone = values.phone.trim();
  const email = values.email.trim();

  return {
    business_name: values.business_name.trim(),
    address: address.length > 0 ? address : null,
    phone: phone.length > 0 ? phone : null,
    email: email.length > 0 ? email : null,
  };
}
