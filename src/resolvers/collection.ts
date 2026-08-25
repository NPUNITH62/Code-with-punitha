import type { Prisma } from "@prisma/client";
import type { GraphQLContext } from "../context.js";
import { assertNonEmpty, assertValidSlug } from "../lib/validation.js";
import { userInputError } from "../lib/errors.js";

const PRISMA_UNIQUE_CONSTRAINT = "P2002";

type CreateCollectionArgs = {
  input: { name: string; slug: string };
};

export const collectionQueries = {
  collections: (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
    return ctx.prisma.collection.findMany({ orderBy: { createdAt: "desc" } });
  },

  collection: (_parent: unknown, args: { id: string }, ctx: GraphQLContext) => {
    return ctx.prisma.collection.findUnique({ where: { id: args.id } });
  },
};

export const collectionMutations = {
  createCollection: async (
    _parent: unknown,
    args: CreateCollectionArgs,
    ctx: GraphQLContext,
  ) => {
    const { name, slug } = args.input;
    assertNonEmpty(name, "name");
    assertValidSlug(slug);

    try {
      return await ctx.prisma.collection.create({ data: { name, slug } });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw userInputError(`a collection with slug "${slug}" already exists`);
      }
      throw err;
    }
  },
};

// Resolves Collection.documents whenever a client asks for the nested list.
export const collectionFieldResolvers = {
  documents: (parent: { id: string }, _args: unknown, ctx: GraphQLContext) => {
    return ctx.prisma.document.findMany({
      where: { collectionId: parent.id },
      orderBy: { createdAt: "desc" },
    });
  },
  // Prisma gives us a Date object; the default String scalar would coerce
  // it via valueOf() into an epoch-milliseconds string, so serialize explicitly.
  createdAt: (parent: { createdAt: Date }) => parent.createdAt.toISOString(),
};

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as Prisma.PrismaClientKnownRequestError).code === PRISMA_UNIQUE_CONSTRAINT
  );
}
