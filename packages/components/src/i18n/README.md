# 言語の追加

新しい組み込み言語を追加するときは、英語カタログをキーとプレースホルダーの基準にします。ロケールは `fr` のような正規化された言語タグで登録してください。`fr-CA` などの地域別設定は `fr` カタログに解決されます。

## 追加手順

1. `messages/fr.ts` を作成し、英語カタログと同じキーをすべて翻訳します。

   ```ts
   import en from './en';

   const fr: { [K in keyof typeof en]: string } = {
     // Provide a translation for every key in en.
   };

   export default fr;
   ```

   この型により、英語側のキー追加時に翻訳漏れがコンパイルエラーになります。

2. `i18n/index.ts` でカタログを import し、`catalogs` と同ファイルの export に追加します。`i18n.spec.ts` にも import し、ICU 構文検証やリッチメッセージ検証など、カタログを列挙する各テストに含めてください。右から左に記述する言語では、言語コードを `rtlLanguages` にも追加します。これにより `locale: 'fr'` とブラウザー設定による `locale: 'auto'` の両方で利用できます。

3. `README.md` と `packages/auth/README.md` の組み込み言語一覧を更新します。

4. フォーマット、spec テスト、Components ビルドを実行します。

   ```sh
   npm run format --workspace=@konemono/nostr-login-components
   cd packages/components
   npx stencil test --spec --runInBand
   cd ../..
   npm run build --workspace=@konemono/nostr-login-components
   ```

## 翻訳時のルール

- キーは英語カタログに合わせて維持し、断片的な前置き・接尾辞キーを追加せず、文全体を翻訳します。
- `{domain}` や `{version}` などの ICU 変数は名前を変えずに残します。必要に応じて ICU MessageFormat の書式や複数形を使い、語順や句読点は対象言語に合わせます。
- リンクなどのリッチ要素は `{learnMoreLink}` のような名前付きプレースホルダーです。プレースホルダーの名前を維持し、文中の位置は翻訳に合わせて移動できます。
- プレースホルダーの値（VNode）とリンク先はコンポーネント側で定義します。翻訳にHTML、Markdownリンク、URLを埋め込まないでください。
- 既存のキーと各キーのプレースホルダーは `messages/en.ts` と `i18n/index.ts` を参照してください。引数の型は `MessageParameters` / `RichMessageParameters` で管理されています。
- アプリの `messages` 上書きも、組み込みカタログと同じキー・プレースホルダー名を使います。未指定のキーは選択言語の組み込みカタログ、次に英語へフォールバックします。
