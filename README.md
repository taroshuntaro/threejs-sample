# threejs-sample

Three.js と Claude Opus 4.6 を使って、リアルタイム 3D シミュレーションの検証・実験をして遊んでいるプロジェクトです。

## コンテンツ

| ページ | 説明 |
|--------|------|
| `/` (V1) | パーティクルベースのブラックホール |
| `/v2.html` (V2) | フラグメントシェーダーによる測地線レイトレーシング・ブラックホール |

## セットアップ

```bash
npm install
npm run dev
```

## 技術スタック

- [Three.js](https://threejs.org/)
- [Vite](https://vite.dev/)
- GLSL (フラグメントシェーダー)
