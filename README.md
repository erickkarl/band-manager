# Band Manager

App web para bandas: acha as músicas nos vídeos de ensaio, corta, dá nome, faz a thumbnail e a descrição, organiza tudo no Google Drive e reúne o que cada integrante precisa para estudar.

Em desenvolvimento. Tudo roda em um servidor comum, sem placa de vídeo e sem conta de IA paga:

| Pasta | O que é |
|---|---|
| `server/`, `public/` | o app: contas, vídeos, cortes, Drive, telas |
| [`cortes/`](cortes/LEIA-ME.md) | acha onde cada música começa e termina |
| `ouvir/` | escuta: transcreve o que é cantado, separa instrumentos, acha tom, BPM e acordes |
| [`pesquisador/`](pesquisador/LEIA-ME.md) | descobre que música é pela letra e monta a ficha |
| `musica/` | cifras, acordes e transposição |

O reconhecimento pelo que é cantado erra pouco, mas nem sempre acha: em ensaios simulados, com banda pesada por cima da voz, ele deu nome a 8 de 14 músicas e não errou nenhuma (português 3 de 3, inglês 4 de 5, espanhol 1 de 6). O que ele não acha fica sem nome para alguém da banda preencher.

## Começar

- **Em um servidor Linux**, com https: siga [deploy/LEIA-ME.md](deploy/LEIA-ME.md).
- **No Windows**: instale o Node 24 ou mais novo, rode `npm install` e `node node_modules/ffmpeg-static/install.js`, abra `iniciar.cmd` e acesse http://localhost:4310.
- **Só experimentar, sem a chave do Google**: `node test/local.js`. Uma pasta do computador faz o papel do Drive: solte um vídeo nela e o app o encontra.

## O que ele faz

- **Ensaios**: o vídeo que alguém põe na pasta da banda no Drive entra sozinho; também dá para enviar pelo navegador. O app acha onde cada música começa e termina, diz qual é e sugere os cortes. Alguém da banda revisa, e só então ele corta, faz a thumbnail e a descrição e manda para o Drive. Duas músicas grudadas podem ser divididas, e um corte partido em dois, juntado. O **Resumo** deixa um texto pronto para o grupo da banda.
- **Pastas por música**: cada música reúne todos os ensaios dela, por data ou por nota. Cada integrante dá a sua nota de 1 a 10; a média, a evolução e a comparação de dois ensaios lado a lado ficam na pasta.
- **Observações**: qualquer integrante escreve em um momento exato do vídeo, para a banda toda ou para um instrumento, e ela aparece por cima da imagem quando o vídeo passa por ali. Os outros respondem ali mesmo e marcam como resolvida. A banda também escolhe o melhor take de cada música.
- **Músicas**: a partir do nome, o app acha a gravação original e reúne letra, tom, BPM, afinação, estrutura, tablaturas, partituras, tutoriais e dicas por instrumento. O que ninguém conferiu aparece como não conferido.
- **Tocar**: letra ou cifra que anda sozinha, troca de tom, capotraste, posição da mão quando a afinação é mais baixa, metrônomo, contagem, repetição de um trecho e, se a gravação foi enviada, um botão para cada instrumento.
- **Tablaturas**: um visualizador próprio toca Guitar Pro e MusicXML com faixas, velocidade, treino, repetição, metrônomo, troca de tom, braço, teclado ou bateria ao vivo e recados por compasso. O som pode ser o do arquivo, o da gravação original ou o de um ensaio. A tablatura vem de um arquivo (enviado ou posto na pasta da música no Drive), de um texto colado, do editor do app, do rascunho feito pelo áudio ou de uma base gerada com os acordes. O app não copia tablaturas de outros sites.
- **Acordes do próprio ensaio**: o app ouve um take de cada música, mostra o acorde do momento sobre o vídeo, diz o andamento (e se a banda acelerou) e monta uma base que toca junto com a gravação. Quando a música não tem cifra, entra uma de rascunho, compasso por compasso. São estimativas: precisam ser conferidas.
- **Gravação original**: quem envia o áudio de uma música ganha tom, BPM, acordes, faixas separadas por instrumento e um rascunho de cifra e de tablatura (Guitar Pro). Rascunho é ponto de partida: precisa ser conferido.
- **Agenda**: lista de cada show ou ensaio, com quem vai, o que falta estudar, o que vale a pena ensaiar e modo palco. Quem abriu a lista antes consegue vê-la sem internet (precisa de endereço https).
- **Afinador e metrônomo**: funcionam no próprio aparelho, sem enviar o som.

Cada pessoa vê primeiro o que serve para o instrumento dela, e pode trocar em "Vendo".

## Primeira vez

1. Crie a conta. Ela administra a banda e gera os convites.
2. Em **Banda**, ligue o Google Drive. O app pede uma chave do Google (ID e chave secreta do cliente OAuth) e mostra o endereço de retorno que deve ser cadastrado nela.
3. Escolha a pasta onde a banda salva os vídeos. Sem ela, os ensaios não entram.

## No Drive

Dentro da pasta escolhida o app cria:

```
Músicas/<nome da música>/   ficha, Vídeos, Partituras, Tablaturas, Cifras e letras, Tutoriais, Áudios, Outros
Ensaios/<data e nome>/      o vídeo completo e atalhos para os cortes
```

O app pede acesso ao Drive inteiro (`drive`), porque precisa ler os vídeos que a banda já pôs lá. Ele só altera arquivos que ele mesmo criou e nunca apaga nada do Drive, nem quando alguém remove uma música ou um ensaio.

## Usar pelo celular e fora de casa

Instalado em um servidor, ele já nasce com https. Instalado em um computador, o app só abre nele até ter um endereço https. O caminho mais simples e gratuito é o Tailscale Funnel; quem visita não precisa instalar nada.

1. Instale o Tailscale neste computador e entre com a sua conta.
2. Rode `tailscale funnel --bg 4310`. Na primeira vez ele pede para autorizar o recurso e depois mostra o endereço, como `https://nome.rede.ts.net`.
3. Crie `data/config.env` com a linha `PUBLIC_URL=https://nome.rede.ts.net` e reinicie o Band Manager.
4. Na chave do Google, troque o endereço de retorno pelo novo, que aparece em **Banda**.
5. Dali em diante, entre sempre pelo endereço novo. Os convites já saem com ele.

Isso deixa a tela de entrada visível na internet. Só entra quem tem conta, e conta só se cria por convite. Para desligar: `tailscale funnel --https=443 off`. O computador precisa ficar ligado.

## Dados

- `data/` guarda contas, músicas, vídeos, cortes e a autorização do Google. Não compartilhe essa pasta.
- `data/copias/` tem uma cópia diária do banco, das últimas sete vezes. Os vídeos não entram nela; eles ficam no Drive.
- Se o disco encher, abra o ensaio e use a opção de liberar espaço. Ela só apaga a cópia deste computador depois de conferir a do Drive.

## Configuração

Pode ir em `data/config.env`, uma por linha, ou no ambiente.

| Nome | Padrão | Uso |
|---|---|---|
| `PORT` | 4310 | Porta |
| `HOST` | 127.0.0.1 | Só este computador. Mude apenas atrás de https |
| `PUBLIC_URL` | http://localhost:4310 | Endereço nos convites e no retorno do Google |
| `BM_DATA` | `./data` | Pasta dos dados (só no ambiente) |
| `BM_QUEUE` | `fila` dentro dos dados | Pedidos para o pesquisador |
| `BM_VIGIA` | 60000 | De quanto em quanto tempo (ms) procurar trabalho na pasta da banda no Drive; 0 desliga |
| `BM_TABS` | 300000 | De quanto em quanto tempo (ms) procurar tablaturas novas nas pastas das músicas no Drive; 0 desliga |
| `BM_LIVRE_GB` | 0 | Espaço mínimo livre; abaixo dele, saem as cópias de vídeo que já estão inteiras no Drive. 0 desliga |
| `BM_LOTE` | 4 | Músicas ouvidas por vez no reconhecimento |
| `BM_OUVIR` | `./ouvir/ouvir.js` | Módulo que escuta os áudios |
| `BM_CORTES` | `./cortes/cortes.js` | Módulo que separa música de conversa (sem ele, o volume decide) |
| `BM_PARADO` | 900000 | Tempo sem avanço (ms) para refazer uma análise de áudio travada |
| `BM_PYTHON`, `BM_MODELOS` | dentro de `ouvir/` | Python e modelos usados por ele |
| `BM_APARELHO` | `cpu`; no Windows, `cuda` | Onde a escuta roda. Windows sem placa NVIDIA: use `cpu`, também no terminal ao baixar os modelos |

## Para quem mexe no código

- `npm test` roda os testes com um ensaio e um Google Drive simulados.
- `node test/demo.js` abre uma banda de mentira em http://localhost:4388 (usuário `ana`, senha `senha-demo`).

## Créditos

alphaTab (MPL-2.0), fonte Bravura (OFL), GeneralUser GS (S. Christian Collins), Barlow (OFL), FFmpeg. Letras do LRCLIB; dados de gravação do MusicBrainz, AcousticBrainz e Deezer.
