const { PrismaClient } = require("@prisma/client");
const { Pool } = require("pg");
const { PrismaPostgreSQL } = require("@prisma/adapter-postgresql");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPostgreSQL(pool);

const prisma = new PrismaClient({ adapter });

module.exports = prisma;
