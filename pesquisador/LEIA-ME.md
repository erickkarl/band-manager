# pesquisador/: responde a fila

O app grava pedidos em `pedidos/` e lê as respostas em `respostas/` (`docs/CONTRATO.md`, seção 3). Este serviço responde todos, sozinho, num contêiner que só enxerga a fila, a base de letras (só leitura) e a própria pasta de estado.

| Arquivo | O que faz |
|---|---|
| `servico.mjs` | Olha a fila, escolhe o motor, cuida de prazo, queda e repetição |
| `fila.mjs` | Lê, confere e publica. Também serve à mão: `node fila.mjs listar`, `apoio <id>`, `identificar <id>`, `comparar <id> "Título\|Artista"` |
| `letras.mjs`, `letras/` | Base local de letras: achar a música por um pedaço mal transcrito |
| `fatos.mjs`, `partes.mjs` | O que sai sem IA: música, gravação original, partes, afinação, dicas |
| `motores.mjs` | O que cada IA pode acrescentar e como é conferido |
| `claude.mjs`, `ferramentas.mjs`, `rotina.md` | Motor `claude` (Claude Code sem tela), as ferramentas e as instruções dele |
| `local.mjs`, `modelo/` | Motor `local` (modelo aberto no processador) |

## Como responde

Todo pedido começa com uma resposta mínima válida, trocada por outra melhor a cada passo. No fim do prazo sai a melhor.

- **identificar** (até 12 min): compara cada trecho com o repertório e com a base inteira. Só o que ficou incerto vai para o `claude`, e a hipótese dele também é comparada com a letra; sem ele, o modelo local, se houver, escolhe entre as candidatas da base, e isso vale só como palpite (0,4 a 0,55). Depois procura de quem é a gravação original, por até 7 min: o MusicBrainz recusa muitos pedidos e cada música leva de 30 s a 2 min.
- **pesquisar** (até 25 min): monta a ficha só com fatos; o `claude`, se houver, completa; senão o modelo local redige resumo e dicas a partir dos fatos; senão ficam os fatos.
- O que a IA devolve é conferido: endereço que não foi aberto não vira fonte; letra e materiais já achados não mudam; o modelo local não pode trazer número, acorde ou assunto novo.
- Limite de uso ou token recusado: o `claude` descansa de 2 a 24 h e a fila segue sem ele. Token novo volta a valer na hora.
- As duas filas andam ao mesmo tempo: quem espera um nome não fica atrás de uma ficha. Rode **um** serviço por fila.
- Se o serviço cai no meio, tenta de novo; na 3ª vez vai sem IA e na 4ª publica o que tem.

## Configuração

| Nome | Padrão | Uso |
|---|---|---|
| `BM_FILA` | `data/fila` | Pasta com `pedidos/` e `respostas/` |
| `BM_LETRAS` | `pesquisador/letras/base` | Base de letras. Sem ela, só o repertório é comparado, pela internet |
| `BM_ESTADO` | `pesquisador/estado` | Tentativas, pausa do `claude`, gravações originais já achadas |
| `CLAUDE_CODE_OAUTH_TOKEN` | | Liga o motor `claude` com a assinatura (`claude setup-token`) |
| `ANTHROPIC_API_KEY` | | O mesmo com chave da API, que **cobra por uso** |
| `BM_CLAUDE_MODELO` | `sonnet` | Modelo |
| `BM_CLAUDE_USD` | `0.50` | Teto por pergunta quando se usa a chave da API |
| `BM_PRAZO_IDENTIFICAR`, `BM_PRAZO_PESQUISAR` | 720000, 1500000 | Prazos em ms |
| `BM_LLAMA`, `BM_MODELO` | na imagem; vazio | Programa e pesos do modelo local. Os dois presentes ligam o motor `local` |
| `BM_SONDA` | 3000 | De quanto em quanto tempo olha a fila (ms) |

O modelo local precisa de uns 4,5 GB (`PESQUISADOR_MEM=7g`) e de processador livre: com o servidor ocupado escreveu 3 guias em 231 s, e disputando todos os núcleos não terminou nenhum em 6 min. Guia que não fica pronto em 10 min sai só com os fatos. Veja `modelo/LEIA-ME.md`.

## Rodar

```
docker build -f pesquisador/Dockerfile -t band-manager-pesquisador .     # na raiz do projeto
```

O serviço já está em `deploy/compose.yml`. As pastas montadas precisam ser do usuário 1500. Sem Docker: `node pesquisador/servico.mjs` (Node 26).

O motor `claude` não tem terminal nem lê arquivos: recebe a busca na web e um servidor de ferramentas próprio (`ferramentas.mjs`) que abre página respeitando o `robots.txt`, confere vídeo e compara letra. Essas ferramentas recusam endereço privado e o que não é https.

## Base de letras

Vem do despejo público do [LRCLIB](https://lrclib.net) (letras enviadas por usuários). As letras têm direitos autorais: a base fica só no servidor da banda e nunca entra no repositório nem na imagem.

```
N="docker run --rm -v $PWD/pesquisador:/p:ro -v /tmp/despejo:/d -v /srv/band-manager/letras:/l node:26-slim node"
$N /p/letras/baixar.mjs ultimo /d            # baixa e recomprime sem nunca abrir os 147 GB; para se restarem menos de 25 GB
$N --max-old-space-size=3000 /p/letras/indexar.mjs /d /l 3
chown -R 1500:1500 /srv/band-manager/letras && rm -r /tmp/despejo
```

Pode rodar de novo com o serviço no ar: a base nova só entra no lugar da antiga quando está pronta.

| Medido em 31/12/2026 (despejo de 12/12/2026) | |
|---|---|
| Baixar | 17 min; 33 GB em disco durante a montagem |
| Indexar | 52 min com prioridade mínima e o servidor ocupado; mais uns 35 GB temporários |
| Base pronta | **15 GB**: 5,7 milhões de textos diferentes, 30,6 milhões de faixas |
| Uma busca | mediana de 0,2 a 0,3 s; 151 MB de memória no processo que mede |

Ficam de fora: instrumentais, letras com menos de 15 palavras e as escritas fora do alfabeto latino.

### Acerto

`letras/medir.mjs` corta pedaços de 40 a 120 palavras de letras da base, estraga como a transcrição estraga (metade dos erros é palavra que some, metade é palavra trocada) e procura. Depois finge que a música, suas regravações e os pot-pourris que a contêm não existem: aí o certo é não responder. "Aceita" é confiança de 0,6 para cima, o que o app usa sem perguntar.

| Palavras erradas | Só letra, português | Só letra, inglês | Com conversa de ensaio, português | Com conversa, inglês |
|---|---|---|---|---|
| 20% | 100% / 100% | 100% / 100% | 97,5% / 97,5% | 97,5% / 97,5% |
| 35% | 100% / 100% | 100% / 100% | 100% / 100% | 97,5% / 97,5% |
| 50% | 100% / 93% | 97% / 95% | 100% / 92,5% | 95% / 75% |
| 65% | 97% / 77% | 90% / 50% | 95% / 60% | 62,5% / 20% |

Cada casa: certa em 1º lugar / certa e aceita (60 buscas por casa sem conversa, 40 com). A certa ficou entre as 5 primeiras nas mesmas proporções, com uma exceção (100% em vez de 97,5%).

- Música desconhecida aceita por engano: 9 em 480 sem conversa (1,9%), 5 em 320 com conversa (1,6%). Quase todas são músicas que citam ou sampleiam um trecho da outra.
- Aceitou a errada com a certa na base: 1 em 800.
- A confiança bate com o acerto: de 0,8 a 0,95 acertou 95 a 98%; acima disso, 99 a 100%; de 0,4 a 0,6, 71 a 73%.
- Só contra o repertório (40 músicas): aceita a certa em 100%, 100%, 99% e 65% dos casos com 20, 35, 50 e 65% de erro; nenhuma troca e nenhum aceite indevido em 800 buscas.

Os pesos de `confianca()` foram ajustados com outras músicas (`medir.mjs 240 5 --ajustar`); a tabela é de `medir.mjs 120 22` e `medir.mjs 80 21 --conversa`. Depois dela entrou só um limite: menos de 12% de pares nunca passa de palpite.

O que esses números **não** dizem: os erros são sorteados, não vêm de uma transcrição de verdade, e as músicas foram sorteadas da própria base. Música que não está no LRCLIB não é achada. Letra quase igual em músicas diferentes engana.


## Testes

`node --test --test-force-exit pesquisador/testes/*.test.mjs`: sem internet, com letras inventadas e um `claude` de mentira.
