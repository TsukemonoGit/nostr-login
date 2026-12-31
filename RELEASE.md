# 公開手順

リポジトリのルートで PowerShell または Git Bash から実行する。エラーが出たら次へ進まずに解決する。

**複数のコマンドをまとめて貼り付けると、途中で失敗しても次が実行されることがある。** コマンドごとに結果を確認し、失敗した場合は公開しない。

事前に機能修正やドキュメントの変更をコミットし、`git status --short` で作業状態を確認する。公開済みのバージョン番号は再利用できない。

バージョンは修正のみなら `patch`、後方互換性のある機能追加なら `minor` を選ぶ。破壊的変更なら `major` を検討する。

components を変更した場合は、auth のソースを変更していなくても「components と auth の両方を変更した場合」の手順を使う。auth が components をバンドルしているため。

## auth のみ変更した場合

### 1. バージョンを上げる

PowerShell・Git Bash 共通。**次の patch と minor はどちらか一方だけ実行する。両方続けて実行しない。**

**修正のみの場合（通常はこちら：patch）**

```bash
npm version patch -w "@konemono/nostr-login" --no-git-tag-version
```

**後方互換性のある機能追加の場合（minor）**

patch を実行せず、代わりにこちらを実行する。

```bash
npm version minor -w "@konemono/nostr-login" --no-git-tag-version
```

### 2. ビルドとテスト

上で選んだバージョン更新を実行したら、次を実行する。PowerShell・Git Bash 共通。

```bash
npm install

# auth は components をバンドルするため、先に components をビルドする
npm run build --workspace="@konemono/nostr-login-components"
npm run build --workspace="@konemono/nostr-login"
npm run test:post-build --workspace="@konemono/nostr-login-components"
npm run test:banner-distribution --workspace="@konemono/nostr-login-components"
npm run test:backup --workspace="@konemono/nostr-login-components"
npm publish --dry-run -w "@konemono/nostr-login"
```

### 3. コミットと公開

変更内容を確認してからバージョン更新をコミットする。

PowerShell の場合:

```powershell
git status --short
git add packages\auth\package.json package-lock.json
git diff --cached
git commit -m "chore: bump auth version"
git push

# 必要なら npm login でログインする
npm whoami
npm publish -w "@konemono/nostr-login"
```

Git Bash の場合:

```bash
git status --short
git add packages/auth/package.json package-lock.json
git diff --cached
git commit -m "chore: bump auth version"
git push

# 必要なら npm login でログインする
npm whoami
npm publish -w "@konemono/nostr-login"
```

## components と auth の両方を変更した場合

components の更新後、auth の開発依存も新しい components 以上を要求するように更新する。`npm install` で lockfile を更新し、両方のパッケージをビルドする。

### 1. バージョンを上げる

PowerShell・Git Bash 共通。**次の patch と minor はどちらか一方だけ実行する。両方続けて実行しない。**

**修正のみの場合（通常はこちら：patch）**

```bash
npm version patch -w "@konemono/nostr-login-components" --no-git-tag-version
npm version patch -w "@konemono/nostr-login" --no-git-tag-version
```

**後方互換性のある機能追加の場合（minor）**

patch を実行せず、代わりにこちらを実行する。

```bash
npm version minor -w "@konemono/nostr-login-components" --no-git-tag-version
npm version minor -w "@konemono/nostr-login" --no-git-tag-version
```

### 2. ビルドとテスト

上で選んだバージョン更新を実行したら、使用するシェルの手順を実行する。

PowerShell の場合:

```powershell
$componentsVersion = (Get-Content packages\components\package.json -Raw | ConvertFrom-Json).version
npm pkg set "devDependencies.@konemono/nostr-login-components=^$componentsVersion" -w "@konemono/nostr-login"
npm install

npm run build --workspace="@konemono/nostr-login-components"
npm run build --workspace="@konemono/nostr-login"
npm run test:post-build --workspace="@konemono/nostr-login-components"
npm run test:banner-distribution --workspace="@konemono/nostr-login-components"
npm run test:backup --workspace="@konemono/nostr-login-components"
npm publish --dry-run -w "@konemono/nostr-login-components"
npm publish --dry-run -w "@konemono/nostr-login"
```

Git Bash の場合:

```bash
components_version=$(grep -m1 '"version"' packages/components/package.json | cut -d '"' -f4)
if [ -z "$components_version" ]; then
  echo "Failed to read components version" >&2
  exit 1
fi
printf 'Using components version %s\n' "$components_version"
npm pkg set "devDependencies.@konemono/nostr-login-components=^${components_version}" -w "@konemono/nostr-login"
npm install

npm run build --workspace="@konemono/nostr-login-components"
npm run build --workspace="@konemono/nostr-login"
npm run test:post-build --workspace="@konemono/nostr-login-components"
npm run test:banner-distribution --workspace="@konemono/nostr-login-components"
npm run test:backup --workspace="@konemono/nostr-login-components"
npm publish --dry-run -w "@konemono/nostr-login-components"
npm publish --dry-run -w "@konemono/nostr-login"
```

### 3. コミットと公開

変更内容を確認してからバージョン更新をコミットする。公開は必ず **components → auth** の順に行う。

PowerShell の場合:

```powershell
git status --short
git add packages\auth\package.json packages\components\package.json package-lock.json
git diff --cached
git commit -m "chore: bump package versions"
git push

# 必要なら npm login でログインする
npm whoami
npm publish -w "@konemono/nostr-login-components"
npm publish -w "@konemono/nostr-login"
```

Git Bash の場合:

```bash
git status --short
git add packages/auth/package.json packages/components/package.json package-lock.json
git diff --cached
git commit -m "chore: bump package versions"
git push

# 必要なら npm login でログインする
npm whoami
npm publish -w "@konemono/nostr-login-components"
npm publish -w "@konemono/nostr-login"
```

`npm run publish`（Lerna）は使わない。`lerna.json` のバージョンが各パッケージと一致していないため。
