# Walkthrough — Document Vault GraphQL API

Written walkthrough of the implementation and key decisions (the assignment allows this
as an alternative to a Loom video). Should take about as long to read as the target 5–10
minutes.

## What this is

A GraphQL API for organizing documents into collections — create/update/delete documents,
move them between collections, search, filter, and paginate. Built with Bun, TypeScript
(strict), GraphQL Yoga (schema-first), PostgreSQL, and Prisma, per the assignment spec.

## Order I built it in

The commit history is the actual build order, not a cleaned-up retelling:

1. **Scaffold** — `package.json`, `tsconfig.json` (strict mode, `noUncheckedIndexedAccess`,
   no `any`), ESLint, `docker-compose.yml` for Postgres.
2. **Prisma schema** — `Collection` and `Document` models, then `prisma migrate dev` to get
   a real generated migration rather than writing SQL by hand.
3. **GraphQL SDL** — `src/schema.graphql`, written before any resolver, so the API shape was
   fixed against the assignment's required operations before I touched implementation.
4. **Server bootstrap** — a thin `graphql-yoga` + `node:http` server, with a single shared
   `PrismaClient` handed to every resolver through GraphQL context.
5. **Collection resolvers**, then **document resolvers** — CRUD, search, pagination, move.
6. **Unit tests** (mocked Prisma) and then an **integration test** against the real
   Dockerized Postgres.
7. **Bonus items** — Dockerfile, GitHub Actions CI, the `bun run sanity` script.
8. **README**.

## Walking through the code

**`prisma/schema.prisma`** — the two models match the domain fields given in the brief
exactly: `Collection(id, name, slug, createdAt)` and
`Document(id, title, content, tags, collectionId, isArchived, createdAt)`. `slug` is
`@unique` — that's what makes duplicate-slug creation a real database constraint, not just
an application-level check. `tags` is `String[]`, Postgres's native array type, so no
join table is needed for something this simple. Both `collectionId` and `createdAt` are
indexed on `Document`, since `documents(collectionId, ...)` and pagination both filter/sort
on them.

**`src/schema.graphql`** — schema-first SDL. `documents` returns a `DocumentConnection`
(`nodes` + `pageInfo { hasNextPage, endCursor }`) rather than a bare list, which is what
makes cursor pagination possible on the client side. Mutations take `input` objects
(`CreateCollectionInput`, etc.) instead of loose scalar arguments — keeps the schema
readable and makes it easy to add optional fields later without breaking existing calls.

**`src/context.ts`** — one `PrismaClient` for the whole process, exposed as
`ctx.prisma` in every resolver. Prisma manages its own connection pool internally, so
there's no reason to construct a client per request.

**`src/resolvers/collection.ts`** and **`document.ts`** — plain resolver functions, no
class-based or decorator magic. `createCollection` validates the name and slug, then tries
the insert; if Postgres rejects it on the unique constraint (`P2002`), that's caught and
re-thrown as a `BAD_USER_INPUT` GraphQL error instead of leaking a raw Prisma error to the
client. `createDocument`/`updateDocument` validate title/content are non-empty (`.trim()`
so whitespace-only strings don't sneak through). `moveDocument` checks both the document and
the target collection exist before touching anything, so a bad id fails cleanly instead of
producing a foreign-key violation.

**`src/lib/validation.ts`** — three small guards: `assertNonEmpty`, `assertValidSlug`
(regex: lowercase letters/numbers, single hyphens, no leading/trailing/double hyphens), and
`assertValidTake` (caps page size at 100 so nobody can ask for `take: 999999999`).

**`src/lib/errors.ts`** — two helpers, `userInputError` and `notFoundError`, both wrapping
`GraphQLError` with an `extensions.code`. This is what turns "reject empty titles ... with
real GraphQL errors rather than unhandled 500s" from a requirement into something testable
— every error path returns HTTP 200 with a structured `errors[]` array, verified with a
script that specifically checked the HTTP status code on every failure case.

**`src/lib/pagination.ts`** — the one piece I thought hardest about. Cursor pagination
needs a stable sort order and a unique cursor field. I sort by `createdAt desc, id desc`
and cursor on `id`: `createdAt` alone can collide (two documents created in the same
millisecond, especially likely in tests or a bulk import), so `id` breaks ties and keeps
page boundaries deterministic. To know `hasNextPage` without a second `COUNT(*)` query, I
fetch `take + 1` rows and check if the extra one came back.

```ts
const rows = await prisma.document.findMany({
  where,
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  take: pageSize + 1,
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
});
const hasNextPage = rows.length > pageSize;
```

**`src/resolvers/document.ts` → `documents` query** — builds a Prisma `where` clause
conditionally: `collectionId` and `isArchived` are exact matches when present, and `search`
becomes a case-insensitive `OR` across `title` and `content` using Postgres `ILIKE` (via
Prisma's `mode: "insensitive"`). All three filters compose — you can search within a
specific collection while excluding archived documents in one query.

## A real bug I hit, and how I found it

After wiring everything up I manually smoke-tested every mutation with `curl` before
trusting it. `createCollection` came back with `"createdAt":"1787636780792"` — a number
string, not a date. Prisma returns `createdAt` as a JS `Date` object, and GraphQL's default
`String` scalar serializer calls `.valueOf()` on non-string objects before stringifying —
for a `Date`, that returns the epoch-millisecond timestamp. So without an explicit resolver,
every `createdAt` field silently turned into the wrong kind of string.

Fix: both `Collection` and `Document` got a small field resolver —
`createdAt: (parent) => parent.createdAt.toISOString()` — that runs `.toISOString()`
explicitly instead of relying on the default scalar coercion. Left a comment at both call
sites, since this is exactly the kind of bug that's easy to silently reintroduce if someone
adds a new `DateTime` field later and forgets the pattern.

## Testing

- **Unit tests** (`src/__tests__/resolvers.test.ts`) mock `PrismaClient` with `bun:test`'s
  `mock()` and exercise resolver logic directly — validation errors, not-found errors, the
  shape of the `where` clause the search resolver builds. No database, so these run in
  under 100ms and are safe in any environment.
- **Integration test** (`src/__tests__/integration.test.ts`) runs the real resolvers against
  the actual Dockerized Postgres: create two collections, create three documents, search,
  paginate across a cursor boundary, move a document, and check the unique-slug constraint
  fires. It uses `describe.if(dbAvailable)` so it skips itself gracefully if Docker isn't
  running, rather than failing `bun run test` for people who haven't started the DB.
- Beyond the test files, I wrote a one-off verification script that hit all 26 requirements
  from the problem statement against a live server on a freshly-migrated database (the exact
  `docker compose up -d && bun install && bun run gendb && bun run dev` sequence from the
  README) — confirmed every query/mutation, every filter combination, and every error path
  behaves as specified, and that HTTP status stays 200 even on GraphQL errors.

## Trade-offs and what I left out

- **No DataLoader.** `Collection.documents` and `Document.collection` each issue a direct
  Prisma call per parent object. That's an N+1 query pattern once someone fetches
  `collections { documents { ... } }` across many collections in one request. I left it out
  because the assignment scope doesn't exercise that access pattern anywhere, and adding
  DataLoader batching before it's needed would be exactly the kind of premature complexity
  the brief asks to avoid. The README's "Extending this" section describes how I'd wire it
  in — batched, request-scoped loaders created inside `createContext`.
- **Validation lives in resolvers, not a schema directive or middleware layer.** For four
  small rules (non-empty title/content, slug format, take bounds) a directive-based
  validation layer would be more machinery than the problem needs.
- **Explicitly out of scope**, per the assignment brief: authentication/RBAC, GraphQL
  Federation, a caching layer (Redis or otherwise), and deployment. None of these are
  implemented, and I didn't stub them out — no fake auth middleware, no placeholder cache
  interface — since unused scaffolding is worse than no scaffolding.

## If I kept going

The README has a short "Extending this" section, but the short version: auth would attach a
`user` to GraphQL context and resolvers would check it where needed; new `documents` filters
(e.g. by tag) are additive to the existing `where`-clause builder; DataLoader would slot into
`createContext` once a real N+1 pattern shows up in practice.
