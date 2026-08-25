import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { collectionMutations } from "../resolvers/collection.js";
import { documentMutations, documentQueries } from "../resolvers/document.js";

// Runs against the real Postgres from docker-compose.yml (see README).
// Skips gracefully if there's no DATABASE_URL / the db isn't reachable,
// so `bun run test` (unit only) never depends on Docker being up.
const prisma = new PrismaClient();
let dbAvailable = true;

beforeAll(async () => {
  try {
    await prisma.$connect();
  } catch {
    dbAvailable = false;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  if (!dbAvailable) return;
  await prisma.document.deleteMany();
  await prisma.collection.deleteMany();
});

const ctx = { prisma };

describe.if(dbAvailable)("integration: document vault flow", () => {
  it("creates a collection, adds documents, searches, moves, and paginates", async () => {
    const collection = await collectionMutations.createCollection(
      null,
      { input: { name: "Papers", slug: "papers" } },
      ctx,
    );
    const other = await collectionMutations.createCollection(
      null,
      { input: { name: "Drafts", slug: "drafts" } },
      ctx,
    );

    for (let i = 0; i < 3; i++) {
      await documentMutations.createDocument(
        null,
        {
          input: {
            title: `Paper ${i} on distributed systems`,
            content: `body ${i}`,
            collectionId: collection.id,
          },
        },
        ctx,
      );
    }

    // search substring match on title
    const searchResult = await documentQueries.documents(
      null,
      { search: "distributed", take: 2 },
      ctx,
    );
    expect(searchResult.nodes).toHaveLength(2);
    expect(searchResult.pageInfo.hasNextPage).toBe(true);

    // follow the cursor to the last page
    const nextPage = await documentQueries.documents(
      null,
      { search: "distributed", take: 2, cursor: searchResult.pageInfo.endCursor },
      ctx,
    );
    expect(nextPage.nodes).toHaveLength(1);
    expect(nextPage.pageInfo.hasNextPage).toBe(false);

    // move one document into the other collection
    const moved = await documentMutations.moveDocument(
      null,
      { id: nextPage.nodes[0]!.id, collectionId: other.id },
      ctx,
    );
    expect(moved.collectionId).toBe(other.id);

    const remainingInOriginal = await prisma.document.count({
      where: { collectionId: collection.id },
    });
    expect(remainingInOriginal).toBe(2);
  });

  it("rejects a duplicate collection slug at the database level", async () => {
    await collectionMutations.createCollection(
      null,
      { input: { name: "Once", slug: "once" } },
      ctx,
    );
    await expect(
      collectionMutations.createCollection(
        null,
        { input: { name: "Twice", slug: "once" } },
        ctx,
      ),
    ).rejects.toThrow(/already exists/);
  });
});
