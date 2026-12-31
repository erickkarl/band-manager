# cortes/: onde cada música começa e termina

Separa música tocada de conversa, afinação, brincadeira no instrumento, batidas soltas e silêncio num vídeo de ensaio. Roda no processador. Contrato: `../docs/CONTRATO.md`, seção 4.

```js
import { disponivel, perfil, decidir } from './cortes.js'
const p = await perfil('ensaio.mp4', { aoAndar: (texto, fracao) => {}, signal })   // pesado, uma vez por ensaio
decidir(p, { sensitivity: .5, minSong: 60, maxGap: 8 })                            // -> [{ start, end, check }], uns milissegundos
```

`decidir()` lança `TypeError` se o que recebe não é um perfil; o app então usa o método do volume.

## Instalar

Precisa de Python 3.12 com `numpy` e `onnxruntime` e do ffmpeg. Os pesos (13 MB) vêm junto, em `pesos/`; origem e licença em `pesos/LICENCAS.md`.

| Variável | Para que serve | Sem ela |
|---|---|---|
| `BM_CORTES_PYTHON` | Python a usar; pode ser o do `ouvir/` | `cortes/.venv` (`uv sync --no-dev`) |
| `BM_FFMPEG` | ffmpeg | o do PATH |
| `BM_CORTES_MODELOS` | pasta com `ouvido.onnx` e `cabeca.onnx` | `cortes/pesos` |
| `BM_CORTES_FIOS` | núcleos usados | até 4 |

## Como funciona

1. `perfil.py` lê o som em blocos (16 kHz) e o passa pelo CED-mini, um modelo aberto que reconhece sons. Sai um vetor a cada 0,16 s.
2. Uma rede pequena, treinada aqui, olha uns 2 min para cada lado e diz, a cada instante, a chance de haver música, um começo ou um fim.
3. `decidir()` acha o caminho mais provável entre "tocando" e "não tocando", ajusta as bordas nos picos e aplica `minSong` e `maxGap`.

## Medido em 31/12/2026

Mesmas gravações para os dois métodos, ajustes padrão. "Achada" quer dizer que o trecho cobre a música com pelo menos metade de coincidência.

| | Sintético, novo | Sintético, volume | Real remontado, novo | Real remontado, volume |
|---|---|---|---|---|
| Músicas | 178 | 178 | 145 | 145 |
| Achadas | 172 (97%) | 116 (65%) | 138 (95%) | 111 (77%) |
| Falsas / partidas / coladas | 0 / 0 / 2 | 18 / 11 / 22 | 0 / 3 / 5 | 2 / 6 / 10 |
| Erro no começo, mediana / p90 | 0,1 s / 3,4 s | 12,6 s / 62 s | 0,2 s / 4,3 s | 7,7 s / 46 s |
| Erro no fim, mediana / p90 | 0,2 s / 0,8 s | 6,0 s / 54 s | 0,8 s / 12 s | 10,4 s / 62 s |
| As duas bordas até 1 s | 68% | 2% | 34% | 3% |
| As duas bordas até 2 s | 80% | 8% | 47% | 9% |
| Começo até 1 s e fim até 2 s | 72% | 6% | 39% | 5% |

- **Sintético**: 30 ensaios do gerador, com músicas, vozes e instrumentos que não entraram no treino.
- **Real remontado**: 12 ensaios e apresentações de bandas de verdade, uma faixa por música, com conversa de podcast entre elas (`bancada/reais.py`). O gabarito é a borda da faixa, que pode incluir conversa ou afinação, então o erro nas bordas está superestimado. Foi este conjunto que mostrou que voz de podcast virava música; o treino ganhou outros podcasts por causa disso, e por isso ele não é um teste totalmente cego.
- Música cortada pela borda do vídeo entra a partir da metade de `minSong`, com aviso. Cortando os 85 ensaios com gabarito em 1.616 pontos: 191 de 194 pedaços de 30 a 60 s achados, 8 falsos.
- Tentado e descartado: puxar o começo para o ataque da banda quando antes só há dedilhado baixo. Piorou mais começos do que melhorou.
- O erro no começo passa de 1 s em cerca de um quarto das músicas sintéticas, sobretudo quando alguém brinca no instrumento até a música entrar.
- A sensibilidade muda pouco: de 0 a 1, no real, partidas vão de 4 a 2 e coladas de 4 a 6. O modelo quase nunca fica em dúvida.
- Não foi medido em ensaio de celular com gabarito marcado por uma pessoa.

Tempo, em 4 núcleos divididos com outros trabalhos: 2 h em 28 a 65 s, conforme a carga, com até 291 MB; 4 h em 54 a 88 s com 416 MB. O perfil de 4 h tem 1 MB.

## Refazer o treino

Na pasta `bancada`, com `uv sync` completo, `BM_FFMPEG` e os pesos do CED em `modelos/orig/ced-mini`:

`fma_lista.py`, `fma_baixar.py`, `fontes.py`, `fontes_mais.py` (fontes) -> `exportar.py ouvido` -> `gerar.py` (ensaios de ajuste, escolha e teste) -> `conversas.py` -> `treinar.py` -> `exportar.py cabeca` -> `avaliar.py`, `ajustar.mjs`, `lote.mjs`, `medir.py`. `atual.mjs` roda o método do volume.

Testes: `node --test cortes/testes/*.test.mjs` (o que usa áudio é pulado sem o ambiente).
