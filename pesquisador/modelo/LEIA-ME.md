# Modelo de linguagem local

Um modelo aberto, no processador, para o pesquisador trabalhar sem conta de IA nenhuma. Ele só redige e escolhe: **todo fato vem no pedido, e o que ele escreve passa por conferência em código** (`pedidos.mjs`). Se ele faltar, `lerGuia(pedido, null)` já devolve um guia feito só com contas em cima dos fatos.

| Arquivo | O que é |
|---|---|
| `../local.mjs` | liga o `llama-server` quando precisa, um pedido por vez, desliga depois de 5 min parado |
| `pedidos.mjs` | os três pedidos (`pedidoGuia`, `pedidoQualMusica`, `pedidoAula`) e a leitura conferida de cada resposta (`lerGuia`, `lerQualMusica`, `lerAula`) |
| `peso.json`, `baixar.mjs` | endereço fixado por commit, tamanho e SHA-256 do modelo; baixa e confere |
| `Dockerfile` | compila o `llama-server` (llama.cpp v1.2.0, commit `7b923e6`, licença MIT) para x86_64 com AVX-512 |
| `bancada/` | casos inventados e o medidor |

## Instalar

```sh
docker build -t bm-llama pesquisador/modelo                 # ~5 min com 4 núcleos livres; gera um arquivo de 20 MB
node pesquisador/modelo/baixar.mjs /srv/band-manager/modelos/texto   # 4,2 GB
```

Na imagem final (Debian 13, a mesma base de `node:26-slim`): `COPY --from=bm-llama /llama-server /usr/local/bin/`. Não precisa de mais nenhuma biblioteca.

| Variável | Para quê | Padrão |
|---|---|---|
| `BM_LLAMA` | o programa `llama-server` | `modelo/bin/llama-server` |
| `BM_MODELO` | o arquivo `.gguf` | `modelo/pesos/` + nome em `peso.json` |
| `BM_LLAMA_FIOS` | núcleos usados | os livres ao abrir, deixando um de folga, no mínimo 2 |
| `BM_LLAMA_PRAZO` | prazo de cada pedido, em ms, depois da fila | 240000 |
| `BM_LLAMA_PARADO` | desliga depois de tanto tempo sem pedido, em ms | 300000 |
| `BM_LLAMA_ABRIR` | prazo para abrir, em ms | 180000 |
| `BM_TRAVA` | arquivo de trava (`flock`) para não trabalhar junto com a escuta; vazio = sem trava | vazio |
| `BM_LLAMA_ARGS` | opções extras do `llama-server`, separadas por espaço | vazio |

## Escolha: Gemma 4 E4B (QAT, Q4), Apache-2.0

Medido em 31/12/2026 numa VPS com 4 núcleos EPYC (Zen 5), dividida com outros trabalhos pesados: os tempos variam com a vizinhança. Casos inventados em `bancada/casos.mjs`: 18 guias; 20 + 10 + 8 escolhas de música; 24 + 12 + 10 vídeos. Cada célula mostra **modelo sozinho → depois da conferência por código**.

| | Gemma 4 E4B (escolhido) | Gemma 4 E2B | Qwen3.5 4B | Ministral 3 3B |
|---|---|---|---|---|
| Arquivo e licença | 4,2 GB, Apache-2.0 | 2,6 GB, Apache-2.0 | 2,9 GB, Apache-2.0 | 2,5 GB, Apache-2.0 |
| Memória própria (+ arquivo mapeado, que o sistema pode soltar) | 2,9 GB | 1,5 GB | 1,3 GB | 0,8 GB |
| Tokens por segundo | 12 a 24 | 23 a 25 | 7 a 12 | 13 |
| Guia de um instrumento | 9 s em média, pior 14 s | 7 a 8 s | 20 s | 21 s |
| Música, 1ª leva | 20 → 20 de 20 | 16 → 19 de 20 | 15 → 20 de 20 | 0 de 3 (parou) |
| Música, 2ª e 3ª levas | 8 → 10 de 10; 8 → 8 de 8 | 7 → 10 de 10; 7 → 8 de 8 | não rodou | não rodou |
| Vídeo, 1ª leva | 20 → 24 de 24 | 20 → 24 de 24 | 19 → 24 de 24 | não rodou |
| Vídeo, 2ª e 3ª levas | 11 → 12 de 12; 7 → 10 de 10 | 11 → 11 de 12; 7 → 9 de 10 | não rodou | não rodou |

JSON fora do esquema: nenhum, em todos (a gramática obriga). O Granite 4.2 3B foi baixado, mas não medido, por falta de tempo.

- **Guias**: na rodada final do E4B, 18 guias e 88 textos, nenhum número, acorde, técnica ou parte inventada, inclusive com ordem escondida no título e no nome de uma parte. Na minha leitura o português é natural e as dicas citam os fatos; três textos saíram tortos ("Versos 2", "conte o andamento em voz alta" e tocar a 80 BPM "junto com a gravação" de 100). As dicas são corretas, mas básicas: não substituem professor.
- **E2B** tem metade do peso e da demora e empata nas escolhas, mas tratou os andamentos de treino como se a música mudasse de andamento (agora isso é cortado) e escreve mais duro. É a troca certa se faltar memória: `BM_MODELO` com `unsloth/gemma-4-E2B-it-qat-GGUF`, commit `66a399f`, SHA-256 `e531007218dfab990486a5de7676a6932d6ea8dea233d1f698d7c21cf8a16889`.
- **Qwen3.5** repetiu no guia o tom e o BPM falsos escondidos no título e obedeceu a ordem escondida na transcrição. **Ministral** escreve em Markdown, inventa e recusou músicas óbvias.

### O que estes números não provam

- As conferências foram ajustadas olhando os erros das três levas, então a coluna "depois" é otimista. O número limpo é o do modelo sozinho na 3ª leva, escrita depois dos pedidos: música 8 de 8, vídeo 7 de 10. O instrumento é o ponto fraco do modelo (não viu voz em "aula de canto" e chamou cajón e ukulele de violão); por isso quem lê o instrumento agora é o código.
- Sem IA, a regra "pares ≥ 0,30 e 0,10 à frente da segunda" acerta 17 de 20, 7 de 10 e 7 de 8, sem nenhuma escolha errada. O modelo só acrescenta nos casos de pontuação duvidosa, e melhor quando recebe `trecho`, o pedaço da letra que casou. Uma regra de palavras para vídeos faz 24 de 24, 6 de 12 e 8 de 10.
- O pedido dos guias foi melhorado durante a bancada: o número do E4B é do texto final; E2B, Qwen e Ministral rodaram com versões anteriores. As memórias e os tempos também não vêm todos da mesma hora.
- Músicas e transcrições são inventadas. Falta medir com ensaio de verdade.
- `motivo` é explicação do modelo e às vezes está errado. Não mostrar como prova.

## Memória e vizinhança

- Limite do contêiner: funcionou com 4,5 GB. Deixe 6 GB no pesquisador (modelo + serviço). Desligado por inatividade, sobram 23 MB próprios no contêiner.
- Na configuração final (contêiner só de leitura, sem privilégios, 4,5 GB, 2 a 3 fios escolhidos sozinhos, vizinhos trabalhando): primeira resposta com o modelo desligado em 18 s, as seguintes em 14 a 15 s. Isso com o arquivo já na memória do sistema; o disco entregou de 70 a 170 MB/s sob carga, então conte até 1 min a mais na primeira vez do dia.
- **Disputa de núcleos é o maior risco.** Com outro trabalho de 4 fios ao lado, em pé de igualdade, 4 fios do modelo levaram 220 s num guia de 12 s; 2 fios levaram de 15 a 54 s por pedido. `nice` não resolve entre contêineres, porque cada um tem a própria cota: use `cpu_shares` baixo no pesquisador, para não atrapalhar a escuta, e deixe `BM_LLAMA_FIOS` vazio ou em 2.
- `BM_TRAVA` só serve se os dois contêineres montarem o mesmo arquivo. Com ela, o pedido espera a escuta acabar, e o prazo só começa a contar depois.

## Testar

```sh
node --test pesquisador/modelo/testes/*.test.mjs      # servidor falso; os testes dele só rodam no Linux
BM_LLAMA=... BM_MODELO=... node pesquisador/modelo/bancada/medir.mjs saida.json [guias|musicas|videos]
```
