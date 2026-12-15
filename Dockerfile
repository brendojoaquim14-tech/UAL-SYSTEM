FROM node:24-bookworm-slim
WORKDIR /app
COPY requirements-danfe.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv \
    && python3 -m venv /opt/danfe \
    && /opt/danfe/bin/pip install --no-cache-dir -r requirements-danfe.txt \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/danfe/bin:${PATH}"
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
COPY --chown=node:node data ./data
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "src/server.mjs"]