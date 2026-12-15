import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Schema changes go over the direct (unpooled) Neon connection when it is set.
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "postgresql://pc:pc@localhost:5432/pageantcoach",
  },
});
