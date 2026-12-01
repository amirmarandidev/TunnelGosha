FROM node:22-alpine

WORKDIR /app
COPY package.json src/*.mjs src/vazirmatn.* ./

ENV NODE_ENV=production
ENV LISTEN_HOST=0.0.0.0
ENV LISTEN_PORT=8080

USER node
EXPOSE 8080

CMD ["node", "server.mjs"]
