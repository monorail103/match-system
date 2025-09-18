

export class Matchmaker implements DurableObject {
  state: DurableObjectState;
  env: Env;
  
  // waitingPlayerはWebSocketオブジェクトのみを保持すればOK
  private waitingPlayer: WebSocket | null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.waitingPlayer = null;
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);
    
    server.accept();

    this.handleWebSocket(server);

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  private async handleWebSocket(ws: WebSocket): Promise<void> {

    if (this.waitingPlayer) {
      // --- マッチング成立 ---
      console.log('Player found, creating game room...');
      const opponentWs = this.waitingPlayer;
      this.waitingPlayer = null;

      const roomId = this.env.GAME_ROOM.newUniqueId();
      const roomStub = this.env.GAME_ROOM.get(roomId);

      // 両プレイヤーに、GameRoomに接続するよう指示
      const roomUrl = `/api/gameroom/${roomId.toString()}`;
      opponentWs.send(JSON.stringify({ type: 'matched', roomUrl: roomUrl }));
      ws.send(JSON.stringify({ type: 'matched', roomUrl: roomUrl }));
      
      // マッチングが済んだソケットは役目を終えたので閉じる
      opponentWs.close(1000, 'Matched');
      ws.close(1000, 'Matched');

    } else {
      // --- 待機中のプレイヤーがいなかった場合 ---
      console.log('No player waiting, adding to queue...');
      this.waitingPlayer = ws;

      ws.send(JSON.stringify({ type: 'waiting' }));

      // 接続が切れた場合の後処理
      const closeOrErrorHandler = () => {
        if (this.waitingPlayer === ws) {
          this.waitingPlayer = null;
          console.log('Waiting player disconnected.');
        }
      };
      ws.addEventListener('close', closeOrErrorHandler);
      ws.addEventListener('error', closeOrErrorHandler);
    }
  }
}