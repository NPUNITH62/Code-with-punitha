# Document Vault — GraphQL API

Take-home assignment for the Product Engineering Intern (Full Stack) role.

A small backend where users organize `Document`s into `Collection`s: create/update/delete
documents, move them between collections, search by title/content, and paginate results.

## Stack

- **Bun** + **TypeScript** (strict, no `any`)
- **GraphQL Yoga**, schema-first (`src/schema.graphql` + resolvers)
- **PostgreSQL** (via Docker Compose)
- **Prisma** (schema + real `migrate dev` migrations, no hand-written SQL)

## Setup

```bash
docker compose up -d
bun install
bun run gendb   # applies prisma migrations + generates the client
bun run dev
```

The API comes up at `http://localhost:4000/graphql` (Yoga ships a GraphiQL UI at that URL
so you can explore the schema and run queries directly in the browser).

Copy `.env.example` to `.env` first if it's not already there — it just points at the
Postgres container from `docker-compose.yml`.

## Testing

```bash
bun run test              # unit tests (mocked Prisma client, no DB needed)
docker compose up -d      # integration tests need the real DB
bun run test:integration
bun run sanity            # lint + typecheck + unit tests, one command
```

The integration test suite (`src/__tests__/integration.test.ts`) truncates and reseeds
the `Collection`/`Document` tables before each test, so run it against a dev database you
don't mind clearing — not production data. It also skips itself automatically if it can't
connect to Postgres, so `bun run test` never depends on Docker being up.

## Example operations

```graphql
mutation {
  createCollection(input: { name: "Research", slug: "research" }) {
    id
    slug
  }
}

mutation {
  createDocument(
    input: {
      title: "Notes on cursor pagination"
      content: "..."
      collectionId: "<collection id>"
      tags: ["graphql", "prisma"]
    }
  ) {
    id
  }
}

query {
  documents(search: "cursor", take: 10) {
    nodes {
      id
      title
      collection {
        name
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
```

## Project structure

```
prisma/schema.prisma       Collection + Document models
src/schema.graphql         GraphQL SDL (schema-first)
src/server.ts              Yoga + HTTP server bootstrap
src/context.ts             shared PrismaClient, injected as GraphQL context
src/resolvers/             Query/Mutation/field resolvers, split by domain type
src/lib/validation.ts      input validation (empty strings, slug format)
src/lib/errors.ts          GraphQLError helpers so failures are typed, not 500s
src/lib/pagination.ts      cursor-based pagination for the documents query
src/__tests__/             unit tests (mocked prisma) + integration test (real DB)
```

## Design decisions & trade-offs

- **Schema-first over code-first.** The assignment asked for a `.graphql` file plus
  resolvers, so `createSchema` from `graphql-yoga` wires the SDL to a plain resolver map
  rather than generating the schema from decorated classes.
- **Cursor pagination on `id`.** Ordering is `createdAt desc, id desc` with the cursor
  pointing at a document `id`. `createdAt` alone isn't guaranteed unique, so `id` breaks
  ties and keeps pagination stable even if two documents are created in the same
  millisecond. One extra row is fetched past `take` to compute `hasNextPage` without a
  second `COUNT` query.
- **Validation happens in resolvers, not the database.** Prisma would eventually reject
  a bad row too (via the unique constraint on `slug`, for example), but by the time that
  happens it's a generic Postgres error. Validating up front (`assertNonEmpty`,
  `assertValidSlug`) lets us return a proper `BAD_USER_INPUT` GraphQL error with a message
  a client can actually show a user, instead of an unhandled 500.
- **`Date` → `String` needs an explicit resolver.** Prisma returns `createdAt` as a JS
  `Date`. GraphQL's default `String` scalar serializer calls `.valueOf()` on non-string
  objects before stringifying, which for a `Date` returns the epoch-millisecond number —
  so without a field resolver, `createdAt` came back as `"1787636780792"` instead of an
  ISO string. Both `Collection.createdAt` and `Document.createdAt` have a small resolver
  that calls `.toISOString()` explicitly. (Left as a comment in the resolver files since
  it's the kind of bug that's easy to reintroduce.)
- **No DataLoader.** `Collection.documents` and `Document.collection` each do a direct
  Prisma call per parent. For the scope of this assignment (no auth, no federation, single
  request patterns shown in the examples above) that's fine; it would start to matter once
  a client fetches `collections { documents { ... } }` at scale and N+1 queries show up in
  practice, not before.
- **What's deliberately not here:** auth/RBAC, caching, deployment config, GraphQL
  Federation — all explicitly out of scope per the assignment brief.

## Extending this

- **Auth** would slot in as GraphQL context: resolve a user from the request in
  `createContext`, and switch resolvers that need it from taking `ctx.prisma` directly to
  also checking `ctx.user`.
- **More filters on `documents`** (e.g. by tag) are additive: extend `DocumentsArgs` and
  the `where` clause in `src/resolvers/document.ts`, no schema-breaking changes needed.
- **DataLoader** for the nested `documents`/`collection` fields would be a drop-in swap
  once N+1 queries actually show up in a real access pattern — batch by `collectionId` /
  document `id` inside `createContext` so it's request-scoped.

## Bonus items included

- `bun run sanity` — lint + typecheck + unit tests in one command
- `Dockerfile` for the API service itself
- `.github/workflows/ci.yml` — runs lint + typecheck + full test suite (unit +
  integration, against a Postgres service container) on every PR
