/**
 * Shapes of the placeholders this app itself inserts (speaker aliases,
 * Privacy Review replacements, mask words, redaction markers). Shared so the
 * secret guard, the mask-word survivor check and name replacement agree.
 */
const APP_PLACEHOLDER_SOURCE =
  String.raw`PERSON_[A-Z][0-9]*|(?:NAME|PLACE|SCHOOL|ORG|TERM|CREDENTIAL|EMAIL|PHONE|URL|IP|POSTAL|ID|SECRET|TOKEN|PASSWORD)_[0-9]+`;
const REDACTION_SOURCE = String.raw`\[(?:REDACTED(?:_[A-Z0-9_]+)?|MASKED|REMOVED)\]`;

/** Matches app placeholders anywhere in a text (use with replace/matchAll). */
export function appPlaceholderPattern() {
  return new RegExp(`(?<![A-Za-z0-9_])(?:${APP_PLACEHOLDER_SOURCE})(?![A-Za-z0-9_])|${REDACTION_SOURCE}`, "g");
}

// Brackets are optional because a capture may stop at, or lose, one of them.
const WHOLE_PLACEHOLDER = new RegExp(
  String.raw`^\[?(?:${APP_PLACEHOLDER_SOURCE}|REDACTED(?:_[A-Z0-9_]+)?|MASKED|REMOVED)\]?$`,
  "i",
);
const TRAILING_PUNCTUATION = /[.,!?;:)\]}>。、！？」』）]+$/u;

/** True when a captured value is nothing but an app placeholder. */
export function isAppPlaceholder(value: string) {
  return WHOLE_PLACEHOLDER.test(value) || WHOLE_PLACEHOLDER.test(value.replace(TRAILING_PUNCTUATION, ""));
}
