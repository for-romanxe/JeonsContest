FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json server.js ./
COPY lib ./lib
COPY assets ./assets
COPY public ./public
COPY home ./home
COPY participants ./participants
COPY auction ./auction
COPY teams ./teams
COPY draft ./draft
COPY schedule ./schedule
COPY results ./results
COPY scrim ./scrim
COPY scripts ./scripts
COPY docs/SPEC.md ./docs/SPEC.md

EXPOSE 8080
CMD ["sh", "scripts/fly-start.sh"]
