# Banco Imobiliário de Países — servidor online próprio

Jogo independente: não usa claude.ai nem contas. Qualquer pessoa com o link joga
(até 4 jogadores online + bots). O modo "mesmo aparelho" continua existindo.

## Testar no seu computador
1. Instale o Node.js (versão 18 ou mais nova): https://nodejs.org
2. Abra o terminal nesta pasta e rode: `node server.js`
3. Acesse http://localhost:3000 — para jogar em rede local use o IP do computador (ex.: http://192.168.0.10:3000).

## Colocar na internet (grátis) — Render.com
1. Crie uma conta em https://github.com e um repositório novo; envie TODOS os arquivos desta pasta (server.js, package.json, jogo.html).
2. Crie uma conta em https://render.com → **New +** → **Web Service** → conecte o repositório.
3. Preencha: Runtime **Node** · Build Command: *(vazio)* · Start Command: `node server.js` · Plano **Free**.
4. Clique em **Create Web Service**. Em ~2 minutos você recebe um link `https://seu-jogo.onrender.com`.
5. Mande esse link aos amigos. Um clica em **Jogar online → Criar sala** e passa o código de 5 letras; os outros entram com o código.

(Railway, Fly.io, Glitch, Koyeb ou qualquer VPS com Node funcionam igual: comando `node server.js`; a porta vem da variável PORT.)

## Observações
- Planos grátis "dormem" após alguns minutos sem uso; o primeiro acesso demora ~30 s.
- As salas ficam na memória: se o servidor reiniciar/dormir, as partidas em andamento se perdem. Salas somem após 24 h.
- Cada jogador precisa de um navegador/aparelho diferente (duas abas do mesmo navegador contam como a mesma pessoa).
- O estado do jogo não é protegido contra trapaça (jogo entre amigos).
- Se alterar o jogo (../index.html), rode `python3 build_public.py` para regenerar `jogo.html`.

## Chat de voz
Dentro de uma sala (lobby e partida) aparece o botão 🎤 "Entrar no chat de voz". Cada pessoa permite o microfone no navegador, pode ligar/desligar o microfone (🎤/🔇), silenciar alguém só para si (🔊) e sair da voz (📞✕). O endereço precisa ser https (o Render já é). Em algumas redes restritas (certas operadoras de celular, empresas, escolas) a conexão de voz pode falhar; nesse caso aparece ⚠️ ao lado do nome.

## Perfil, skins e Ranking Mundial

- **Perfil / skins / conquistas** ficam salvos no navegador de cada jogador (botão PERFIL no menu).
- **Ranking mundial**: só vitórias em partidas online contra pessoas reais. O servidor valida cada vitória (mínimo de 2 humanos, partida terminada normalmente, pelo menos 5 rodadas e 90 s de jogo, partida nunca contada antes, limite de vitórias por hora) e só ele escreve em `ranking/`. Cada jogador tem uma chave secreta (gerada no navegador) que impede se passar por outro jogador.
- O ranking é gravado em `dados-ranking.json` (pasta do servidor, ou `DATA_DIR`). No plano grátis do Render o disco é temporário: o ranking pode zerar quando o servidor é reiniciado. Para guardá-lo, use um disco persistente e defina `DATA_DIR`. As skins de recompensa já ganhas continuam salvas no aparelho do jogador.
- Limite honesto: nenhum servidor consegue impedir que dois amigos combinem de "dar" vitórias um ao outro; o limite por hora e a duração mínima apenas dificultam.

## Caixas de Skins (servidor)
- Botão **CAIXAS DE SKINS** no menu. Seis caixas (Comum, Rara, Épica, Lendária, Mítica, Suprema), aberturas cinematográficas e inventário de skins.
- Com este servidor, o **tempo de jogo ativo**, o **sorteio** (aleatório de verdade, `crypto.randomInt`), as caixas ganhas e a **Caixa Suprema** são validados e guardados no servidor (`boxes/` em `dados-ranking.json`). O navegador não consegue escrever caixas nem skins nele (erro 403).
- O tempo só conta com partida em andamento, aba visível e interação recente; o servidor limita o avanço ao relógio dele, então acelerar o relógio do aparelho não adianta.
- **Caixa Suprema**: só por vitória online com exatamente 4 humanos reais (partida validada pelo servidor), uma única vez por conta; ela vem com o Demônio Roxo e nunca repete.
- Sem este servidor (versão aberta no claude.ai) as caixas funcionam, mas ficam salvas só no aparelho e sem validação de servidor.
- Render grátis: o disco é temporário. Para não perder caixas, ranking e Suprema ao reiniciar, use disco persistente e defina `DATA_DIR`.

## Por que minha vitória não entrou no ranking?
Abra `https://SEU-SERVIDOR.onrender.com/diag`: ele mostra as mínimas exigidas e as últimas vitórias recusadas com o motivo (partida curta, poucas rodadas, mesmo aparelho, bot venceu, servidor reiniciou, etc.). Os mesmos motivos aparecem nos logs do Render.

## Modo 2x2 (times)
Formato "2 contra 2": Jogadores 1 e 3 = Time A, 2 e 4 = Time B. Parceiros não pagam aluguel um ao outro, não se atacam com cartas/roubo e vencem juntos (clássico: quando o time adversário inteiro falir; competitivo: maior soma de pontos). Funciona local (modo 4 jogadores ou solo com bots) e online (host escolhe "2 contra 2"; precisa de 4 vagas, completadas com bots). No ranking, todos os humanos do time vencedor ganham a vitória.

No 2x2 os parceiros usam a mesma cor, escolhem o time na sala (botões "Entrar neste time" / "Ir para o Time"), podem construir hotéis, desenvolver e vender os bens um do outro (o dinheiro sai de quem age) e podem vender bens do parceiro para quitar dívidas. As cartas continuam individuais.

## Amigos
Perfil → aba **👥 Amigos**: mostra seu código de amigo (6 caracteres), adiciona amigos pelo código e lista quem está online. Tocar num amigo (ou num jogador do Ranking) abre o perfil dele: skin equipada, vitórias online, posição no ranking, partidas, aproveitamento, conquistas e skins. Os perfis ficam em `profiles/` no servidor (só o dono escreve o próprio; as vitórias online vêm do ranking validado, o resto é informado pelo próprio jogador). A lista de amigos fica salva no aparelho de cada um.

## Atualização: 15 classes
Rebalanceamento das classes e 5 novas (Político, Apostador, Comunista, Assassino, Joker). Para atualizar no GitHub, substitua os 4 arquivos (server.js, package.json, jogo.html, README.md).

## Desempenho
Qualidade gráfica Auto/Desempenho/Equilibrada/Alta e Monitor de desempenho nas Configurações. Animações fora de vista agora ficam pausadas.

## Atualização: classes Direita e Esquerda
- **Direita** (Privatizar, 5 usos): controla uma propriedade por 2 rodadas completas (cadeado no tabuleiro); sem dono = ninguém compra, com dono = o aluguel vai para a Direita. Paga 1,2x (1º uso) ou 1,5x (demais) de aluguel nos rivais por 10 rodadas.
- **Esquerda** (Políticas Públicas, 3 usos de 90% de desconto na compra de países; Programa Nacional de Incentivo 1x, 20% de desconto coletivo por 5 rodadas). Paga 1,2x de aluguel e 15% a mais para evoluir/construir.
- Basta substituir os 4 arquivos (`server.js`, `package.json`, `jogo.html`, `README.md`).
