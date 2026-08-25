import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createSchema, createYoga } from "graphql-yoga";
import { createContext } from "./context.js";
import { resolvers } from "./resolvers/index.js";

const typeDefs = readFileSync(new URL("./schema.graphql", import.meta.url), "utf-8");

const schema = createSchema({ typeDefs, resolvers });

const yoga = createYoga({ schema, context: createContext });

const port = Number(process.env.PORT ?? 4000);
const server = createServer(yoga);

server.listen(port, () => {
  console.log(`Document Vault GraphQL API ready at http://localhost:${port}/graphql`);
});
