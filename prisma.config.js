const { defineConfig } = require("@prisma/config");
const dotenv = require('dotenv');


dotenv.config();

module.exports = defineConfig({
      schema: "./src/prisma/schema.prisma",

  datasource: {
    url: process.env.DATABASE_URL,
  },
});
