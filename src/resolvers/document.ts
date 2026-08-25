import type { Prisma } from "@prisma/client";
import type { GraphQLContext } from "../context.js";
import { assertNonEmpty } from "../lib/validation.js";
import { notFoundError } from "../lib/errors.js";
import { paginateDocuments } from "../lib/pagination.js";

type DocumentsArgs = {
  collectionId?: string | null;
  search?: string | null;
  isArchived?: boolean | null;
  take?: number | null;
  cursor?: string | null;
};

type CreateDocumentArgs = {
  input: {
    title: string;
    content: string;
    tags?: string[] | null;
    collectionId: string;
  };
};

type UpdateDocumentArgs = {
  id: string;
  input: {
    title?: string | null;
    content?: string | null;
    tags?: string[] | null;
    isArchived?: boolean | null;
  };
};

export const documentQueries = {
  documents: async (_parent: unknown, args: DocumentsArgs, ctx: GraphQLContext) => {
    const where: Prisma.DocumentWhereInput = {
      ...(args.collectionId ? { collectionId: args.collectionId } : {}),
      ...(args.isArchived != null ? { isArchived: args.isArchived } : {}),
      ...(args.search
        ? {
            OR: [
              { title: { contains: args.search, mode: "insensitive" } },
              { content: { contains: args.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const page = await paginateDocuments(ctx.prisma, where, args.take, args.cursor);
    return {
      nodes: page.nodes,
      pageInfo: { hasNextPage: page.hasNextPage, endCursor: page.endCursor },
    };
  },
};

export const documentMutations = {
  createDocument: async (
    _parent: unknown,
    args: CreateDocumentArgs,
    ctx: GraphQLContext,
  ) => {
    const { title, content, tags, collectionId } = args.input;
    assertNonEmpty(title, "title");
    assertNonEmpty(content, "content");

    const collection = await ctx.prisma.collection.findUnique({
      where: { id: collectionId },
    });
    if (!collection) throw notFoundError("Collection", collectionId);

    return ctx.prisma.document.create({
      data: { title, content, tags: tags ?? [], collectionId },
    });
  },

  updateDocument: async (
    _parent: unknown,
    args: UpdateDocumentArgs,
    ctx: GraphQLContext,
  ) => {
    const existing = await ctx.prisma.document.findUnique({ where: { id: args.id } });
    if (!existing) throw notFoundError("Document", args.id);

    const { title, content, tags, isArchived } = args.input;
    if (title != null) assertNonEmpty(title, "title");
    if (content != null) assertNonEmpty(content, "content");

    return ctx.prisma.document.update({
      where: { id: args.id },
      data: {
        ...(title != null ? { title } : {}),
        ...(content != null ? { content } : {}),
        ...(tags != null ? { tags } : {}),
        ...(isArchived != null ? { isArchived } : {}),
      },
    });
  },

  deleteDocument: async (_parent: unknown, args: { id: string }, ctx: GraphQLContext) => {
    const existing = await ctx.prisma.document.findUnique({ where: { id: args.id } });
    if (!existing) throw notFoundError("Document", args.id);

    await ctx.prisma.document.delete({ where: { id: args.id } });
    return true;
  },

  moveDocument: async (
    _parent: unknown,
    args: { id: string; collectionId: string },
    ctx: GraphQLContext,
  ) => {
    const existing = await ctx.prisma.document.findUnique({ where: { id: args.id } });
    if (!existing) throw notFoundError("Document", args.id);

    const targetCollection = await ctx.prisma.collection.findUnique({
      where: { id: args.collectionId },
    });
    if (!targetCollection) throw notFoundError("Collection", args.collectionId);

    return ctx.prisma.document.update({
      where: { id: args.id },
      data: { collectionId: args.collectionId },
    });
  },
};

// Resolves Document.collection whenever a client asks for the parent collection.
export const documentFieldResolvers = {
  collection: (parent: { collectionId: string }, _args: unknown, ctx: GraphQLContext) => {
    return ctx.prisma.collection.findUniqueOrThrow({ where: { id: parent.collectionId } });
  },
  // see the same note in resolvers/collection.ts - avoid the epoch-ms String coercion
  createdAt: (parent: { createdAt: Date }) => parent.createdAt.toISOString(),
};
