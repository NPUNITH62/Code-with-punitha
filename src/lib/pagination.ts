import type { PrismaClient, Document, Prisma } from "@prisma/client";
import { assertValidTake } from "./validation.js";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export type DocumentPage = {
  nodes: Document[];
  hasNextPage: boolean;
  endCursor: string | null;
};

/**
 * Cursor-based pagination over Document, ordered newest first.
 * We ask Prisma for one extra row past `take` so we know whether there's
 * a next page without a separate count query.
 */
export async function paginateDocuments(
  prisma: PrismaClient,
  where: Prisma.DocumentWhereInput,
  take: number | null | undefined,
  cursor: string | null | undefined,
): Promise<DocumentPage> {
  assertValidTake(take);
  const pageSize = Math.min(take ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

  const rows = await prisma.document.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasNextPage = rows.length > pageSize;
  const nodes = hasNextPage ? rows.slice(0, pageSize) : rows;
  const last = nodes.at(-1);

  return {
    nodes,
    hasNextPage,
    endCursor: last ? last.id : null,
  };
}
