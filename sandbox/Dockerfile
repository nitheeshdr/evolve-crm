FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js child.js ./
USER node
EXPOSE 4100
CMD ["node", "server.js"]
