import { describe, it, expect, mock } from "bun:test";
import type { GraphQLContext } from "../context.js";
import { collectionMutations, collectionQueries } from "../resolvers/collection.js";
import { documentMutations, documentQueries } from "../resolvers/document.js";

// Small fake Prisma client - just enough surface area for these resolvers.
// Keeps the unit tests fast and independent of a real database.
function fakeContext(overrides: Record<string, unknown> = {}): GraphQLContext {
  const prisma = {
    collection: {
      findMany: mock(async () => []),
      findUnique: mock(async () => null),
      create: mock(async (args: { data: unknown }) => ({
        id: "col-1",
        createdAt: new Date(),
        ...args.data as object,
      })),
    },
    document: {
      findMany: mock(async () => []),
      findUnique: mock(async () => null),
      create: mock(async (args: { data: unknown }) => ({
        id: "doc-1",
        isArchived: false,
        createdAt: new Date(),
        ...args.data as object,
      })),
      update: mock(async (args: { data: unknown }) => ({
        id: "doc-1",
        ...args.data as object,
      })),
      delete: mock(async () => ({ id: "doc-1" })),
    },
    ...overrides,
  };
  return { prisma } as unknown as GraphQLContext;
}

describe("collection resolvers", () => {
  it("createCollection rejects an empty name", async () => {
    const ctx = fakeContext();
    await expect(
      collectionMutations.createCollection(
        null,
        { input: { name: "  ", slug: "ok-slug" } },
        ctx,
      ),
    ).rejects.toThrow("name cannot be empty");
  });

  it("createCollection rejects a malformed slug", async () => {
    const ctx = fakeContext();
    await expect(
      collectionMutations.createCollection(
        null,
        { input: { name: "Fine", slug: "Not A Slug!" } },
        ctx,
      ),
    ).rejects.toThrow(/not a valid slug/);
  });

  it("createCollection creates with a valid name + slug", async () => {
    const ctx = fakeContext();
    const result = await collectionMutations.createCollection(
      null,
      { input: { name: "Research", slug: "research" } },
      ctx,
    );
    expect(result.name).toBe("Research");
    expect(result.slug).toBe("research");
  });

  it("collections lists everything ordered by newest first", async () => {
    const ctx = fakeContext();
    await collectionQueries.collections(null, {}, ctx);
    expect(ctx.prisma.collection.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
    });
  });
});

describe("document resolvers", () => {
  it("createDocument rejects empty title", async () => {
    const ctx = fakeContext({
      collection: { findUnique: mock(async () => ({ id: "col-1" })) },
    });
    await expect(
      documentMutations.createDocument(
        null,
        { input: { title: "", content: "hi", collectionId: "col-1" } },
        ctx,
      ),
    ).rejects.toThrow("title cannot be empty");
  });

  it("createDocument rejects empty content", async () => {
    const ctx = fakeContext({
      collection: { findUnique: mock(async () => ({ id: "col-1" })) },
    });
    await expect(
      documentMutations.createDocument(
        null,
        { input: { title: "Hi", content: "   ", collectionId: "col-1" } },
        ctx,
      ),
    ).rejects.toThrow("content cannot be empty");
  });

  it("createDocument errors when the target collection does not exist", async () => {
    const ctx = fakeContext();
    await expect(
      documentMutations.createDocument(
        null,
        { input: { title: "Hi", content: "hi", collectionId: "missing" } },
        ctx,
      ),
    ).rejects.toThrow(/was not found/);
  });

  it("deleteDocument errors when the document does not exist", async () => {
    const ctx = fakeContext();
    await expect(
      documentMutations.deleteDocument(null, { id: "missing" }, ctx),
    ).rejects.toThrow(/was not found/);
  });

  it("moveDocument errors when the target collection does not exist", async () => {
    const ctx = fakeContext({
      document: { findUnique: mock(async () => ({ id: "doc-1" })) },
      collection: { findUnique: mock(async () => null) },
    });
    await expect(
      documentMutations.moveDocument(null, { id: "doc-1", collectionId: "missing" }, ctx),
    ).rejects.toThrow(/was not found/);
  });

  it("moveDocument updates the document's collectionId on success", async () => {
    const ctx = fakeContext({
      document: {
        findUnique: mock(async () => ({ id: "doc-1" })),
        update: mock(async (args: { data: unknown }) => ({ id: "doc-1", ...args.data as object })),
      },
      collection: { findUnique: mock(async () => ({ id: "col-2" })) },
    });
    const result = await documentMutations.moveDocument(
      null,
      { id: "doc-1", collectionId: "col-2" },
      ctx,
    );
    expect(result.collectionId).toBe("col-2");
  });

  it("documents query builds a case-insensitive OR filter for search", async () => {
    const findMany = mock(async (_args: { where: { OR?: unknown } }) => []);
    const ctx = fakeContext({ document: { findMany } });
    await documentQueries.documents(null, { search: "hello" }, ctx);
    const call = findMany.mock.calls[0]?.[0];
    expect(call?.where.OR).toEqual([
      { title: { contains: "hello", mode: "insensitive" } },
      { content: { contains: "hello", mode: "insensitive" } },
    ]);
  });
});
