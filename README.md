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
