interface GameState {
  players: { [key: string]: { ws: WebSocket; hp: number } };
  playerIds: string[];
  turn: string; // どちらのプレイヤーのターンか (playerA or playerB)
  gameOver: boolean;
}

export class GameRoom implements DurableObject {
  state: DurableObjectState;
  env: Env;
  gameState: GameState;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.gameState = {
      players: {},
      playerIds: [],
      turn: 'playerA',
      gameOver: false,
    };
  }

  async fetch(request: Request) {
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // サーバー側のWebSocketを accept() して通信可能な状態にする
    server.accept();

    // accept() した後のWebSocketをハンドラに渡す
    this.handleSession(server);

    // クライアント側のWebSocketをレスポンスとして返す
    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  // WebSocket接続を処理するメインのメソッド
  async handleSession(ws: WebSocket) {
    // 3人目以降の接続は拒否
    if (this.gameState.playerIds.length >= 2) {
      ws.close(1000, 'Room is full');
      return;
    }

    // プレイヤーを登録 (1人目をplayerA, 2人目をplayerBとする)
    const playerId = this.gameState.playerIds.length === 0 ? 'playerA' : 'playerB';
    this.gameState.playerIds.push(playerId);
    this.gameState.players[playerId] = { ws, hp: 100 };

    // 接続してきたクライアントに、あなたのIDはこれだと伝える
    ws.send(JSON.stringify({ type: 'identity', playerId: playerId }));

    ws.addEventListener('message', async (msg) => {
      try {
        const data = JSON.parse(msg.data as string);
        await this.handlePlayerAction(playerId, data);
      } catch (e) {
        this.broadcast({ type: 'error', message: 'Invalid message format' });
      }
    });

    ws.addEventListener('close', () => this.handleDisconnect(playerId));
    ws.addEventListener('error', () => this.handleDisconnect(playerId));

    // 2人揃ったらゲーム開始
    if (this.gameState.playerIds.length === 2) {
      this.startGame();
    }
  }

  // ゲーム開始処理
  startGame() {
    console.log('Game starting!');
    this.broadcast({ type: 'gameStart', message: 'The duel begins!' });
    this.broadcastState();
  }

  // プレイヤーのアクションを処理
  async handlePlayerAction(playerId: string, data: { action: string }) {
    if (this.gameState.gameOver) return; // ゲーム終了後は操作不可
    if (this.gameState.turn !== playerId) return; // 自分のターンでなければ操作不可

    if (data.action === 'attack') {
      const opponentId = playerId === 'playerA' ? 'playerB' : 'playerA';
      const damage = Math.floor(Math.random() * 16) + 10; // 10〜25のダメージ
      this.gameState.players[opponentId].hp -= damage;

      // HPが0以下になったかチェック
      if (this.gameState.players[opponentId].hp <= 0) {
        this.gameState.players[opponentId].hp = 0;
        this.gameState.gameOver = true;
        this.broadcastState(); // 最終状態を送信
        this.broadcast({ type: 'gameOver', winner: playerId });
        
        // (発展) ここでD1に戦績を書き込む処理を呼ぶ
        
        // 全員の接続を切断
        this.gameState.playerIds.forEach(pId => this.gameState.players[pId].ws.close(1000, 'Game Over'));
      } else {
        // ターンを交代
        this.gameState.turn = opponentId;
        this.broadcastState();
      }
    }
  }

  // プレイヤーの切断処理
  handleDisconnect(playerId: string) {
    if (this.gameState.gameOver) return;

    this.gameState.gameOver = true;
    const winner = playerId === 'playerA' ? 'playerB' : 'playerA';
    this.broadcast({ type: 'gameOver', winner: winner, reason: 'Opponent disconnected.' });
    
    // 生き残っているプレイヤーの接続も閉じる
    if (this.gameState.players[winner]) {
      this.gameState.players[winner].ws.close(1000, 'Opponent disconnected.');
    }
  }

  // 現在のゲーム状態を全員に送信
  broadcastState() {
    const stateForPlayers = {
      type: 'stateUpdate',
      turn: this.gameState.turn,
      players: {
        playerA: { hp: this.gameState.players['playerA']?.hp },
        playerB: { hp: this.gameState.players['playerB']?.hp },
      },
    };
    this.broadcast(stateForPlayers);
  }

  // 全員にメッセージを送信するヘルパー
  broadcast(message: object) {
    const serializedMessage = JSON.stringify(message);
    for (const pId of this.gameState.playerIds) {
      this.gameState.players[pId]?.ws.send(serializedMessage);
    }
  }
}