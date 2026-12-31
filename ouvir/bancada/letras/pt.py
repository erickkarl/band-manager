"""Letras originais escritas para o teste (livres). Não são de nenhuma música existente."""
ESTILOS = ["rock brasileiro, guitarra distorcida, bateria pesada, voz masculina rouca", "pop rock, guitarra limpa, baixo marcante, bateria, voz feminina forte",
           "punk rock rápido, guitarras sujas, voz masculina gritada", "rock alternativo anos 90, voz masculina, guitarra com chorus, bateria",
           "hard rock, riff de guitarra, voz feminina rasgada, bateria forte", "balada rock, violão e guitarra, voz masculina emotiva, bateria lenta",
           "indie rock, guitarras com reverb, voz feminina suave, bateria", "metal melódico, bumbo duplo, voz masculina potente", 
           "reggae rock, guitarra no contratempo, baixo grave, voz masculina", "blues rock, guitarra solo, voz masculina grave, bateria"]
LETRAS = {
"avenida": """[verse]
A chuva cai na avenida vazia
O semáforo pisca sem ninguém pra olhar
Eu carrego o peso da fotografia
De um verão que não quis terminar

[chorus]
E eu grito teu nome no meio da rua
Ninguém responde, só a luz da lua
Eu volto pra casa sem saber voltar
A cidade inteira parece o teu lugar

[verse]
O rádio do vizinho toca baixinho
Uma canção que a gente não dançou
Eu perco a chave, eu perco o caminho
Mas guardo o riso que você deixou""",
"motor": """[verse]
Liga o motor que a noite é nossa
Joga a mochila no banco de trás
O asfalto canta, a poeira engrossa
Deixa o relógio, não volto jamais

[chorus]
Acelera, acelera, o mundo ficou pequeno
Acelera, acelera, eu já provei teu veneno
Se a estrada acabar eu invento um lugar
Acelera, acelera, até o sol levantar

[verse]
Posto fechado, café requentado
Um mapa rasgado, um disco arranhado
Quem tem pressa não olha pro lado
Quem tem medo já ficou parado""",
"patrao": """[verse]
Acordo cedo, pego o trem lotado
O café queimou, o pão ficou pra trás
O chefe grita, o salário atrasado
E a televisão dizendo que tem paz

[chorus]
Não, não vou me ajoelhar
Não, não vou me calar
Eles contam o dinheiro, eu conto os dias
Não, não vou me ajoelhar

[verse]
O muro da escola tem tinta fresca
Escreveram tudo que eu quis dizer
Apaga o muro, a palavra regressa
Quem tá com fome não vai esquecer""",
"cartas": """[verse]
Achei tuas cartas dentro da gaveta
Letra torta, cheiro de jasmim
Você dizia que o amor é um cometa
Que passa perto e nunca tem fim

[chorus]
Me diz onde é que a gente errou
Me diz quem foi que se cansou
Eu ainda guardo a tua xícara na mesa
Esperando a tua certeza

[verse]
O tempo passa devagar na sala
A cortina dança sem ninguém
Eu falo sozinho e a parede fala
Que quem espera nunca vai além""",
"fogo": """[verse]
Tem fogo na sola da minha bota
Tem pólvora no meu coração
Eu não aceito a tua derrota
Eu não nasci pra pedir perdão

[chorus]
Vem, vem dançar no meio do incêndio
Vem, vem quebrar todo esse silêncio
Hoje a cidade vai ouvir meu nome
Hoje ninguém vai dormir com fome

[verse]
Segura firme a minha mão gelada
O teto treme, o vidro vai cair
Se for o fim, que seja na estrada
Com a guitarra ligada até explodir""",
"mar": """[verse]
Meu avô dizia que o mar tem memória
Que cada onda traz um nome no sal
Eu sento na pedra e escuto a história
De um barco perdido no temporal

[chorus]
Leva, leva, leva essa saudade
Leva pro fundo, leva pra longe de mim
Eu fico na areia contando a verdade
De um amor que o vento levou no fim

[verse]
A noite desce, acende a fogueira
Minha mãe canta pra gente dormir
O tempo é rede, a vida é peneira
Só fica o que a gente aprende a sentir""",
"janela": """[verse]
Da minha janela eu vejo o seu prédio
Quinto andar, a cortina azul
Eu invento assunto, eu finjo que é tédio
Te mando mensagem de norte a sul

[chorus]
Olha pra cá, só mais uma vez
Eu ensaiei tudo em português
Mas quando você aparece no portão
Eu perco a fala, eu perco o chão

[verse]
Sexta-feira o elevador parou
Nós dois sozinhos, luz de emergência
Você sorriu, o mundo começou
E eu esqueci toda a minha ciência""",
"rei": """[verse]
Na torre mais alta o rei adormeceu
A coroa enferrujou na chuva
O povo canta o que ninguém escreveu
A espada quebra dentro da luva

[chorus]
Levanta, a noite já terminou
Levanta, o medo nos abandonou
Mil vozes marcham sobre o trovão
Ninguém segura esta multidão

[verse]
Os cavalos correm sem cavaleiro
As bandeiras queimam no porto
Quem foi soldado virou padeiro
E planta trigo no reino morto""",
"praia": """[verse]
Domingo de sol, chinelo na mão
Meu cachorro late pro caminhão
A vizinha chama, tem feijoada
E a gente canta sem saber nada

[chorus]
Deixa a maré subir, deixa o dia passar
Tudo que é meu cabe dentro do olhar
Deixa a maré subir, não precisa correr
Tem tanta coisa boa pra gente viver

[verse]
Meu primo trouxe um velho violão
Faltava corda, sobrava canção
E quando a lua acendeu o mar
Ninguém queria mais trabalhar""",
"bar": """[verse]
Garçom, me traz mais uma dose
Que a madrugada não quer me levar
Ela foi embora sem deixar recado
Só o batom na borda do meu lugar

[chorus]
Eu bebo, eu bebo pra esquecer o que eu sei
Eu toco a guitarra que eu nunca paguei
O diabo sentou na cadeira do lado
E disse, meu filho, cê tá acabado

[verse]
O dono do bar já virou as cadeiras
A rua tá fria, meu carro não pega
Eu conto mentiras, invento besteiras
Mas quem me conhece sabe que eu nego""",
"satelite": """[verse]
Um satélite passa sobre o quintal
Eu mando um sinal com a lanterna do meu pai
Será que alguém lê esse jornal
Ou é só silêncio que vem e que vai

[chorus]
Alô, alô, alguém aí do outro lado
Meu planeta anda meio desligado
Se você me ouve, toca uma canção
Que eu tô girando fora da estação

[verse]
Minha professora disse que as estrelas
São cartas velhas que a luz escreveu
Eu fico acordado só pra lê-las
E uma delas parece que respondeu""",
"dezembro": """[verse]
Dezembro chegou batendo na porta
Com a mala cheia de roupa e poeira
Minha cidade parece mais torta
Mas o teu abraço é minha fronteira

[chorus]
Eu voltei, eu voltei, mesmo sem saber por quê
Eu voltei, eu voltei, só pra ver você
O trem demorou, o ano foi cruel
Mas eu trouxe a chuva dentro do chapéu

[verse]
Os meninos cresceram, a rua mudou
Fecharam o cinema, abriram um banco
O que a gente prometeu não acabou
Tá escrito a giz no muro branco""",
}
