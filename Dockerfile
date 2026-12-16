FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY app.js calls.js atlas.js config.js ./
COPY middlewares ./middlewares
COPY model ./model
RUN node model/supabase-ca.js
COPY routes ./routes
RUN chmod -R a+rX /app
ENV NODE_ENV=production
USER node
EXPOSE 3100
CMD ["node", "app.js"]
