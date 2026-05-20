FROM node:24-alpine

# Install build tools for native modules
RUN apk add --no-cache python3 make g++ libc6-compat

# Enable Corepack (required for Yarn 4)
RUN corepack enable

# Ensure Yarn 4 is activated
RUN corepack prepare yarn@4.14.1 --activate

WORKDIR /usr/src/node-app

COPY package.json yarn.lock ./

# Install dependencies using Yarn 4
RUN yarn install --immutable

COPY . .

EXPOSE 3000

CMD ["yarn", "start"]
