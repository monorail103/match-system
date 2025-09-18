import handleMatch from './route/api/match';
// Durable Objectクラスを両方エクスポート
export { Matchmaker } from './matchmaker';
export { GameRoom } from './gameroom';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // マッチングリクエスト (/api/match)
    if (url.pathname === '/api/match') {
      return handleMatch(request, env);
    }
    
    // ゲームルームへの接続リクエスト
    const roomMatch = url.pathname.match(/^\/api\/gameroom\/([a-f0-9]+)$/);
    if (roomMatch) {
      const roomIdString = roomMatch[1];
      if (roomIdString.length !== 64) {
          return new Response('Invalid Room ID format', { status: 400 });
      }

      // 文字列からDurable Object IDを復元
      const roomId = env.GAME_ROOM.idFromString(roomIdString);
      const roomStub = env.GAME_ROOM.get(roomId);
      
      // リクエストをGameRoomに転送
      return roomStub.fetch(request);
    }

    if (url.pathname === '/') {
        return new Response(clientHtml, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    return new Response('Not Found', { status: 404 });
  },
};

// 動作確認用のHTMLクライアントも更新
const clientHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Duel Game</title>
  <style>
    body { font-family: sans-serif; display: grid; place-items: center; }
    .hidden { display: none; }
    #gameBoard { border: 1px solid #ccc; padding: 16px; }
    .player { margin: 8px; padding: 8px; border: 1px solid #eee; }
    .player.active { border-color: blue; }
    progress { width: 100%; }
  </style>
</head>
<body>
  <h1>マッチングのテスト</h1>

  <div id="lobby">
    <button id="matchButton">Find Match</button>
    <p>Status: <span id="status">Idle</span></p>
  </div>

  <div id="game" class="hidden">
    <div id="gameBoard">
      <div id="playerA" class="player">
        <h3>Player A (You)</h3>
        <progress id="hpA" value="100" max="100"></progress>
      </div>
      <div id="playerB" class="player">
        <h3>Player B (Opponent)</h3>
        <progress id="hpB" value="100" max="100"></progress>
      </div>
      <button id="attackButton" disabled>Attack</button>
    </div>
    <p>Game Status: <span id="gameStatus"></span></p>
  </div>

  <h2>Log:</h2>
  <pre id="log"></pre>

  <script>
    const lobbyDiv = document.getElementById('lobby');
    const gameDiv = document.getElementById('game');
    const matchButton = document.getElementById('matchButton');
    const statusEl = document.getElementById('status');
    const logEl = document.getElementById('log');
    const attackButton = document.getElementById('attackButton');
    const gameStatusEl = document.getElementById('gameStatus');
    const hpA_bar = document.getElementById('hpA');
    const hpB_bar = document.getElementById('hpB');
    const playerA_div = document.getElementById('playerA');
    const playerB_div = document.getElementById('playerB');

    let myPlayerId = '';

    function log(message) {
      logEl.textContent += message + '\\n';
    }

    // WebSocketを管理する変数
    let ws;

    function connectToGameRoom(roomUrl) {
      log(\`Connecting to game room at \${roomUrl}...\`);
      
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = wsProtocol + '//' + window.location.host + roomUrl;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        log('Connected to game room!');
        lobbyDiv.classList.add('hidden');
        gameDiv.classList.remove('hidden');
      };

      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        log('Received: ' + JSON.stringify(data));

        switch(data.type) {
          case 'identity':
            myPlayerId = data.playerId;
            log('You are ' + myPlayerId);
            // IDに応じて表示を更新
            if (myPlayerId === 'playerA') {
              document.querySelector('#playerA h3').textContent = 'Player A (You)';
              document.querySelector('#playerB h3').textContent = 'Player B (Opponent)';
            } else {
              document.querySelector('#playerA h3').textContent = 'Player A (Opponent)';
              document.querySelector('#playerB h3').textContent = 'Player B (You)';
            }
            break;
          case 'gameStart':
            // 最初に受け取ったstateUpdateで自分のIDを判定する
            gameStatusEl.textContent = data.message;
            break;
          case 'stateUpdate':
            updateGameState(data);
            break;
          case 'gameOver':
            gameStatusEl.textContent = \`Game Over! \${data.winner === myPlayerId ? 'You Win!' : 'You Lose.'}\`;
            attackButton.disabled = true;
            break;
        }
      };
      
      ws.onclose = () => log('Game connection closed.');
      ws.onerror = (err) => log('Game WebSocket Error: ' + err);
    }
    
    function updateGameState(state) {
        hpA_bar.value = state.players.playerA.hp;
        hpB_bar.value = state.players.playerB.hp;
        gameStatusEl.textContent = \`It's \${state.turn}'s turn.\`;

        if (state.turn === myPlayerId) {
            attackButton.disabled = false;
            if (myPlayerId === 'playerA') {
                playerA_div.classList.add('active');
                playerB_div.classList.remove('active');
            } else {
                playerB_div.classList.add('active');
                playerA_div.classList.remove('active');
            }
        } else {
            attackButton.disabled = true;
            if (myPlayerId === 'playerA') {
                playerB_div.classList.add('active');
                playerA_div.classList.remove('active');
            } else {
                playerA_div.classList.add('active');
                playerB_div.classList.remove('active');
            }
        }
    }

    matchButton.addEventListener('click', () => {
      log('Finding match...');
      statusEl.textContent = 'Connecting...';
      
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = wsProtocol + '//' + window.location.host + '/api/match';
      const matchWs = new WebSocket(wsUrl);

      matchWs.onmessage = (event) => {
        const data = JSON.parse(event.data);
        log('Matchmaker says: ' + JSON.stringify(data));
        if (data.type === 'waiting') {
          statusEl.textContent = 'Waiting for another player...';
        } else if (data.type === 'matched') {
          statusEl.textContent = 'Match Found! Joining room...';
          matchWs.close(); // マッチング用WSは閉じる
          connectToGameRoom(data.roomUrl);
        }
      };
    });
    
    attackButton.addEventListener('click', () => {
        log('Sending attack...');
        ws.send(JSON.stringify({ action: 'attack' }));
        attackButton.disabled = true; // 攻撃後はボタンを無効化
    });

  </script>
</body>
</html>
`;