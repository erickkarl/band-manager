# Pesquisador do Band Manager: responde a fila. Sem rede para o app nem para os dados da banda.
#   docker build -f pesquisador/Dockerfile -t band-manager-pesquisador .        (na raiz do projeto)
#   --build-arg CLAUDE=0 deixa de fora o Claude Code (cerca de 250 MB) para quem não vai usar o token
#   --build-arg LLAMA=bm-llama inclui o modelo local (antes: docker build -t bm-llama pesquisador/modelo); os pesos entram por volume
ARG LLAMA=scratch
FROM ${LLAMA} AS llama

FROM node:26-slim
ARG CLAUDE=1
ARG CLAUDE_VERSAO=2.1.358
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/* \
  && if [ "$CLAUDE" = 1 ]; then npm install -g --no-fund --no-audit @anthropic-ai/claude-code@$CLAUDE_VERSAO && claude --version && npm cache clean --force; fi
WORKDIR /app
# o colchete deixa a cópia ser opcional: sem LLAMA não há arquivo e o motor local fica desligado
COPY --from=llama /llama-serve[r] /usr/local/bin/
COPY package.json ./
COPY musica ./musica
COPY pesquisador ./pesquisador
ENV NODE_ENV=production NODE_NO_WARNINGS=1 HOME=/tmp BM_FILA=/fila BM_LETRAS=/letras BM_ESTADO=/estado BM_LLAMA=/usr/local/bin/llama-server
USER 1500:1500
# vivo.json é regravado a cada 15 s: parado há 2 minutos é serviço travado
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "process.exit(Date.now()-JSON.parse(require('fs').readFileSync('/estado/vivo.json')).em<120000?0:1)"
ENTRYPOINT ["tini", "--"]
CMD ["node", "pesquisador/servico.mjs"]
