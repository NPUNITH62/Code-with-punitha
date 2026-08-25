import {
  collectionQueries,
  collectionMutations,
  collectionFieldResolvers,
} from "./collection.js";
import { documentQueries, documentMutations, documentFieldResolvers } from "./document.js";

export const resolvers = {
  Query: {
    ...collectionQueries,
    ...documentQueries,
  },
  Mutation: {
    ...collectionMutations,
    ...documentMutations,
  },
  Collection: collectionFieldResolvers,
  Document: documentFieldResolvers,
};
