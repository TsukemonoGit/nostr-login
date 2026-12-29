# 公開手順（@konemono/nostr-login）

リポジトリのルートで実行する。

```bash
npm install
npm version minor -w @konemono/nostr-login   # 修正のみなら patch
npm run build                                # 忘れると古い dist が公開される
git add packages/auth/package.json package-lock.json
git commit -m "chore: bump @konemono/nostr-login to vX.Y.Z"
git push
npm login                                    # 未ログインの場合
npm publish -w @konemono/nostr-login
```

- `components` も変更した場合は、そちらのバージョン更新と公開を先に行う。
- `npm run publish`（lerna）は使わない（`lerna.json` のバージョンが各パッケージと不一致）。
