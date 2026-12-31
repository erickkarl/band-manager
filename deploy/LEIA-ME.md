# Band Manager em um servidor

Para uma máquina Linux x86-64 com Docker, 4 núcleos, 16 GB de memória e uns 100 GB livres. Não precisa de placa de vídeo.

## Instalar

1. Aponte um endereço para o servidor e libere as portas 80 e 443. O certificado https sai sozinho.
2. No servidor, crie as pastas. Os contêineres rodam com o usuário 1500:
   ```sh
   mkdir -p /srv/band-manager/{dados,fila/pedidos,fila/respostas,modelos/ouvir,modelos/texto,letras,pesquisador,caddy/data,caddy/config}
   chown -R 1500:1500 /srv/band-manager/{dados,fila,modelos,letras,pesquisador} && chmod 700 /srv/band-manager/dados
   ```
3. Copie `deploy/exemplo.env` para `/srv/band-manager/.env`, com o seu endereço em `ENDERECO`.
4. No seu computador: `sh deploy/publicar.sh root@servidor`. Vai a versão gravada no git.
5. A primeira conta só pode ser criada de dentro do servidor, para ninguém tomar a instalação antes de você:
   `ssh -L 4310:127.0.0.1:4310 root@servidor`, abra http://localhost:4310 e crie a banda. Depois entre pelo endereço https.

Para trazer uma instalação que já existe, pare o Band Manager antigo e copie `data/` para `/srv/band-manager/dados` (dono 1500:1500).

## Modelos e base de letras

Sem eles o app corta, organiza e faz thumbnails, mas não reconhece as músicas. Rode uma vez, no servidor, depois da primeira publicação, em `/srv/band-manager/codigo`:

```sh
# escuta: 8,4 GB
docker run --rm -v /srv/band-manager/modelos/ouvir:/modelos/ouvir -w /app/ouvir -e HF_HOME=/tmp/hf band-manager-app /opt/ouvir/bin/python -m ouvir baixar
```

A base de letras é opcional e fica só no servidor: veja "Base de letras" em `pesquisador/LEIA-ME.md`.

O modelo de texto também é opcional. Ele escreve as dicas de estudo e desempata músicas parecidas:

```sh
docker build -t bm-llama pesquisador/modelo
docker run --rm -v "$PWD/pesquisador:/p:ro" -v /srv/band-manager/modelos/texto:/m node:26-slim node /p/modelo/baixar.mjs /m     # 4,2 GB
chown -R 1500:1500 /srv/band-manager/modelos
```

Depois tire o `#` das três linhas `PESQUISADOR_` do `.env` e publique de novo. A escuta e o modelo de texto usam a mesma trava (`/fila/pesado.trava`): um espera o outro, para caberem nos 16 GB.

## O que roda

| Contêiner | O que faz |
|---|---|
| `caddy` | https. É o único que atende a internet |
| `app` | o Band Manager, os cortes e a escuta, no processador |
| `pesquisador` | descobre que música foi tocada e monta a ficha. Lê a web, por isso não enxerga os dados da banda |

## Cuidar

- Ver o que está acontecendo: `docker compose logs -f app pesquisador`, em `/srv/band-manager/codigo/deploy`.
- Voltar à versão anterior: ela fica em `/srv/band-manager/codigo.antes`. Entre em `deploy` lá dentro e rode `docker compose up -d --build`.
- Cópia de segurança: `/srv/band-manager/dados/copias` tem o banco dos últimos sete dias, no próprio servidor. Leve uma cópia para fora de vez em quando, ou ligue os backups da hospedagem.
- Espaço: com menos de `LIVRE_GB` livres, o app apaga as cópias de vídeo que já conferiu no Drive.
