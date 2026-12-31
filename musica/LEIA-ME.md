# musica/: fontes musicais do Band Manager

Módulo ESM sem dependências e sem IA (Node 26). Acha a gravação original de uma música e entrega dados, letra e links de material. O contrato está em `../docs/CONTRATO.md`, seção 2.

```js
import { criar } from './musica.js'
const m = criar()                       // ou criar({ fetch, espera }) nos testes
const lista = await m.candidatas('tempo perdido legiao')            // para a pessoa escolher
const ref   = await m.referencia({ title: 'Hurt', artist: 'Johnny Cash' })  // -> Nine Inch Nails, 1994
const letra = ref && await m.letra(ref)       // null se não bater com a original
const itens = ref ? await m.materiais(ref) : []
const harm  = ref && await m.harmonia(ref)    // null quando o Hooktheory não tem a música
```

**Rode em segundo plano.** `referencia` + `letra` + `materiais` levou de 9 a 114 s por música (mediana 46 s), porque o MusicBrainz recusa muitos pedidos (503) e aceita um por segundo. O módulo insiste até 20 vezes. Use uma única instância de `criar()` no servidor e guarde o resultado.

## O que vem além do contrato

| Onde | Campo | Para que serve |
|---|---|---|
| `referencia` | `avisos` | Frases para mostrar à pessoa: "é regravação", datas que não batem, empate no mesmo ano |
| `referencia` | `original`, `pedido` | `original: false` quando o artista pedido fez regravação; aí `pedido` guarda o título e o artista pedidos. Senão, `pedido` é `null` |
| `referencia` | `key` | Tom estimado por computador, ou `null` |
| `referencia` | `tipo`, `mbid`, `videos` | Tipo de lançamento, código no MusicBrainz e vídeos candidatos |
| `materiais` | `verificado: false` | O link não foi aberto pelo módulo; mostre como "não conferido" |
| `materiais` | `nota` | Ressalva, como "Transcrição gerada por computador" |
| `harmonia` | função nova | `{ key, modal, bpm, time, partes: [{ parte, acordes }], source }`: tom, andamento, compasso e progressões anotados por gente |

Mostre "conferir" quando `confidence < 0.8` ou quando houver `avisos`.

## Como a original é escolhida

1. Procura gravações de estúdio do artista pedido, primeiro em álbuns oficiais. Ao vivo, karaokê, remix, cover e "versão X" ficam fora.
2. Procura gravação mais antiga de outro artista. Só troca o artista com prova: mesma obra no MusicBrainz, ou letra parecida no LRCLIB com data anterior no MusicBrainz. Homônima com a letra errada não conta: vale a letra com tempos, na maioria dos registros daquele artista, e um registro solto não desmente dezenas.
3. Sem data confiável do artista pedido, não troca: avisa.
4. Empate no mesmo ano: fica quem tem mais lançamentos, com aviso e confiança menor.

Data só do iTunes nunca troca o artista, porque erra com frequência.

## Taxa de acerto

Acerto = artista, álbum e ano (± 1) iguais ao esperado, ao vivo na internet, em 31/12/2026.

| Rodada | Acertos |
|---|---|
| 16 músicas novas, lista escrita antes de rodar | **14 de 16** |
| 26 músicas, antes das correções | 21 de 26 |
| 43 músicas (todas acima e Wonderwall) | 41 de 43 |
| 12 músicas, código de hoje (só `referencia`) | 11 de 12 |

A rodada de 12 confere uma mudança: quando o MusicBrainz só tem um relançamento de décadas depois, o ano do iTunes limita a busca pela original (é assim que Valerie chega a The Zutons, 2006). O erro foi Como Nossos Pais: ficou com Elis Regina, do mesmo ano de Belchior, com aviso e confiança 0,38. As 43 não foram repetidas depois da mudança.

**Espere algo perto de 14 em 16 com músicas novas.** Os 41 de 43 são otimistas, porque corrigi o código depois de ver os erros dessas mesmas listas. Nas 26, o programa contou 20; "Eu Sei" era erro meu na resposta esperada.

Na rodada final de 43:

- Letra: 42 sincronizadas e 1 simples. A conferência é por artista, título e duração (até 3 s); ninguém ouviu para checar.
- Tablatura: 39. BPM: 36.
- Confiança ≥ 0,8 em 33, das quais 32 certas. Abaixo disso, 9 de 10 certas.

Erros que ficaram:

- **Evidências**: responde Chitãozinho & Xororó (1990). A original é de Leonardo Sullivan (1989).
- **Me Chama**: responde Marina Lima (1984); eu esperava Lobão, autor da música. Os dois discos são de 1984 e as fontes divergem. Atenção: veio com confiança 0,98 e sem aviso.

Original não identificada: **À Sua Maneira** aponta a gravação do Capital Inicial e avisa que é versão, sem chegar à música do Soda Stereo. Contei como acerto porque era o esperado para a letra em português.

As respostas esperadas foram conferidas na Wikipédia na maior parte. Algumas, sobretudo da lista nova, vieram de conhecimento geral. Em poucas aceitei qualquer álbum; em "Sozinho", aceitei Peninha ou Sandra de Sá, porque não confirmei quem gravou antes.

## Fontes

| Fonte | Usada para | Observação |
|---|---|---|
| MusicBrainz | Obra, datas, original | Muitos 503 |
| Deezer, iTunes | Álbum, capa, duração, ISRC, link | |
| LRCLIB | Letra simples e sincronizada | |
| AcousticBrainz | Tom e BPM | Parado em 2022 e fora do ar em 31/12/2026: uma tentativa curta e segue sem ele. Estimativa automática: o BPM pode vir em dobro ou pela metade |
| Hooktheory | Tom, BPM, compasso, progressões | Anotado por usuários. Só a página pública da música; de 9 músicas testadas, 6 estavam lá |
| Songsterr | Link de tablatura e cifra | Só páginas públicas; `/api/` é proibido no robots.txt e não é usado. Parte das transcrições é gerada por computador |
| YouTube | Link do vídeo oficial, das faixas de estudo e das aulas que o Songsterr liga à música | Nada é baixado |
| cifras.com.br | Um link de cifra | `verificado: false` |
| Cifra Club, Letras | Não usados | O Cifra Club dá 403 |

**robots.txt:** Deezer (`api.deezer.com`), iTunes (`/search`) e MusicBrainz (`/ws`) são APIs públicas, mas o robots.txt delas proíbe robôs genéricos. São usadas como API, com ritmo baixo e `User-Agent: BandManager/0.2`. Para seguir o robots.txt ao pé da letra, seria preciso tirá-las, e a busca da original deixaria de funcionar.

## Limites

- Use `pesquisar` em toda música nova. O módulo dá uma resposta rápida; o pesquisador confere se há gravação anterior.
- Música fora do MusicBrainz ou com título muito comum pode voltar `null` ou com aviso.
- Com o MusicBrainz fora do ar, a resposta vem com confiança menor e aviso.

## Testes

```
node --test musica/testes         26 testes, sem internet, sobre respostas gravadas
node musica/testes/gravar.mjs     grava de novo as respostas dos testes (usa a internet)
```

As respostas gravadas não têm letra de verdade: cada palavra foi trocada por uma inventada, sorteada e não guardada.
