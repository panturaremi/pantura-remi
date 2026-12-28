FROM node:22-slim
WORKDIR /app
COPY . .
RUN npm install --prefix apps/backup-node --omit=dev
ENV DATA_FILE=/tmp/backup-data.json
USER node
EXPOSE 8080
CMD ["node", "apps/backup-node/server.js"]
