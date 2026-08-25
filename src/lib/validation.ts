import { userInputError } from "./errors.js";

// lowercase letters, numbers, single hyphens between words. no leading/trailing/double hyphens.
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function assertNonEmpty(value: string, field: string): void {
  if (value.trim().length === 0) {
    throw userInputError(`${field} cannot be empty`);
  }
}

export function assertValidSlug(slug: string): void {
  if (!SLUG_PATTERN.test(slug)) {
    throw userInputError(
      `"${slug}" is not a valid slug (use lowercase letters, numbers, and single hyphens, e.g. "my-collection")`,
    );
  }
}

export function assertValidTake(take: number | null | undefined): void {
  if (take != null && (take <= 0 || take > 100)) {
    throw userInputError("take must be between 1 and 100");
  }
}
