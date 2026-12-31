# App do Band Manager: Node, ffmpeg e a escuta em Python (processador).
FROM node:26-trixie-slim AS node_modules
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && rm -rf node_modules/ffprobe-static node_modules/ffmpeg-static

# Um Python só, do ouvir/, serve à escuta e aos cortes. O git é para as dependências que não estão no PyPI.
FROM ghcr.io/astral-sh/uv:0.14-trixie-slim AS python
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
ENV UV_PYTHON_INSTALL_DIR=/opt/python UV_PROJECT_ENVIRONMENT=/opt/ouvir UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_NO_CACHE=1
WORKDIR /ouvir
COPY ouvir/pyproject.toml ouvir/uv.lock ouvir/.python-version ./
RUN uv sync --frozen --no-dev --managed-python

FROM node:26-trixie-slim AS app
# O ffmpeg do Debian: o pacote estático do npm não traz o filtro que escreve na thumbnail (drawtext).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg fonts-dejavu-core tini && rm -rf /var/lib/apt/lists/*
ENV FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe BM_FFMPEG=/usr/bin/ffmpeg
COPY --from=python /opt/python /opt/python
COPY --from=python /opt/ouvir /opt/ouvir
WORKDIR /app
COPY --from=node_modules /app/node_modules ./node_modules
COPY package.json ./
COPY ouvir ./ouvir
COPY cortes ./cortes
COPY musica ./musica
COPY server ./server
COPY public ./public
ENV NODE_ENV=production BM_DATA=/dados BM_QUEUE=/fila BM_PYTHON=/opt/ouvir/bin/python BM_MODELOS=/modelos/ouvir BM_CORTES_PYTHON=/opt/ouvir/bin/python BM_TRAVA=/fila/pesado.trava PYTHONDONTWRITEBYTECODE=1 HOST=127.0.0.1 PORT=4310
USER 1500:1500
EXPOSE 4310
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:4310/api/health').then(r=>r.json()).then(j=>process.exit(j.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["tini", "--"]
CMD ["node", "server/index.js"]

FROM app AS testes
USER root
COPY test ./test
CMD ["node", "--test", "--test-force-exit", "--test-timeout=600000", "test/app.test.js", "test/cifra.test.js", "test/drive.test.js", "test/espaco.test.js", "test/media.test.js", "test/vigia.test.js"]
