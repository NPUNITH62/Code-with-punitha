import { GraphQLError } from "graphql";

/**
 * Thin wrapper so validation failures come back as proper GraphQL errors
 * (with a stable `code` extension) instead of bubbling up as an unhandled
 * 500 from a thrown Error / Prisma exception.
 */
export function userInputError(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: "BAD_USER_INPUT" },
  });
}

export function notFoundError(entity: string, id: string): GraphQLError {
  return new GraphQLError(`${entity} with id "${id}" was not found`, {
    extensions: { code: "NOT_FOUND" },
  });
}
