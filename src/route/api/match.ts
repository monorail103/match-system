/**
 * /api/match へのリクエストを処理するハンドラ
 * @param request リクエストオブジェクト
 * @param env 環境変数 (Durable Objectを含む)
 * @returns レスポンスオブジェクト
 */
export default async function handleMatch(request: Request, env: Env): Promise<Response> {
  // Durable Objectは、同じIDを渡せば必ず同じインスタンスにアクセスできる。
  // ここでは "MATCHMAKER_SINGLETON" という固定の名前をIDとして使い、
  // 全てのプレイヤーが単一のマッチングプールにアクセスするようにする。
  const id = env.MATCHMAKER.idFromName('MATCHMAKER_SINGLETON');
  const stub = env.MATCHMAKER.get(id);

  // リクエストをそのままDurable Objectに転送する
  return stub.fetch(request);
}