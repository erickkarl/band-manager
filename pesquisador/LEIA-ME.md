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

`letras/colher.mjs` corta pedaços de 40 a 120 palavras e letras inteiras da base (português, inglês e espanhol), estraga como a transcrição estraga (metade dos erros é palavra que some, metade é palavra trocada), às vezes põe conversa de ensaio em volta, e procura. Metade das vezes finge que a música, suas regravações e os pot-pourris que a contêm não existem: aí o certo é não responder. `letras/ajustar.mjs` acerta os pesos de `confianca()` com metade dos casos e mede na outra. "Aceita" é confiança de 0,6 para cima, o que o app usa sem perguntar.

Certa e aceita, por parte de palavras erradas (1.915 buscas, metade usada na medida):

| | 0% | 20% | 35% | 50% | 65% | Desconhecida aceita por engano |
|---|---|---|---|---|---|---|
| Letra inteira | 100% | 100% | 100% | 100% | 92% | 0,7% |
| Letra inteira com conversa | 100% | 100% | 100% | 96% | 92% | 1,1% |
| Pedaço | 97% | 100% | 100% | 88% | 58% | 0,7% |
| Pedaço com conversa | 100% | 94% | 96% | 93% | 21% | 0% |

- Nenhuma vez aceitou a errada com a certa na base (480 buscas).
- A confiança bate com o acerto: de 0,6 a 0,8 acertou 89%; de 0,8 a 0,9, 97%; acima disso, mais de 99%.
- Com 40 letras reais de licença livre, sem erro nenhum: achou as 7 que estão na base e aceitou uma errada entre as outras 33, com 0,7.
- Só contra o repertório (40 músicas): aceita a certa em 100%, 100%, 97% e 60% dos casos com 20, 35, 50 e 65% de erro; nenhuma troca e nenhum aceite indevido.

**Refrão repetido não é prova repetida.** Uma frase comum cantada dez vezes ("for the first time") enche uma janela do texto e parecia certeza. Por isso a confiança conta pares de palavras *diferentes* (`provas`) e quanto do texto todo a letra explica (`inteiro`).

O que esses números **não** dizem: os erros são sorteados, não vêm de uma transcrição de verdade. Música que não está no LRCLIB não é achada. Letra quase igual em músicas diferentes engana.

## Testes

`node --test --test-force-exit pesquisador/testes/*.test.mjs`: sem internet, com letras inventadas e um `claude` de mentira.
