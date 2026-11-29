# Headless-browser UI gate for AI-generated add-ons. No secrets, internal network only.
# Build context is the repo root (needs public/vendor React runtime).
FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /app
COPY uicheck/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY uicheck/server.js ./
COPY public/vendor/react.production.min.js public/vendor/react-dom.production.min.js ./vendor/
USER pwuser
EXPOSE 4200
CMD ["node", "server.js"]
