import { PrismaClient } from "@prisma/client";

// One client for the whole process - Prisma manages its own connection pool
// internally, so we don't want to spin up a new client per-request.
export const prisma = new PrismaClient();

export type GraphQLContext = {
  prisma: PrismaClient;
};

export function createContext(): GraphQLContext {
  return { prisma };
}
