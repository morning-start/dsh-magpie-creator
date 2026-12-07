---
name: magpie-plugin-npm
description: 把 magpie 插件发到 npm 上，以及发完之后账号那一侧怎么管：第一次发布怎么本地引导（scoped 包名、--access public、--provenance=false）、Trusted Publisher 怎么配/查/撤销（每包一份、2FA 只能真人、非 TTY 拿不到链接怎么办）、tag → CI → OIDC 的日常发版、`latest` 与预发布 dist-tag、发错了怎么 deprecate 而不是 unpublish，以及 E403 / EUSAGE provenance / EOTP / 0.0.0-stage / 404 / 版本端点 200 但根文档 404 这些报错的真实含义。当你要「发版」「配 trusted publisher」「npm 上版本不对」「dist-tag 指错了」「撤销信任」「deprecate」「首次发布」「npm 报 403/404/需要 2FA」时用。它只管 registry 那一侧；改版本号、就绪检查、打包走 `scripts/release.mjs`，沙盒演练走 `magpie_sandbox`，都不在这个技能里。
---

# magpie 插件发到 npm

`scripts/release.mjs` 管到「就绪检查、打包、发布命令」为止。**再往上是账号与 registry 的事**：信任关系、凭据、名字、标签、弃用、对账——这个技能管这一段。

下面每条判据都是真实跑出来的，不是文档转述。

## 一、先看清自己在哪一段

判断包在不在 npm 上，**只用 registry 的 JSON，不用 `npm view`**：

```bash
# @ 保留原样，/ 编码成 %2f。版本端点是最权威的判据。
curl -s "https://registry.npmjs.org/@scope%2fname/<version>" | jq '.version, ._npmUser'
```

| 你在哪 | 判据 | 走哪 |
|---|---|---|
| 包名在 npm 上**还不存在** | 版本端点 404 | 「引导」——必须本地发一次 |
| 包已存在，要发新版 | 版本端点 200 | 打 tag，CI 用 OIDC 发 |
| 发了但别人装不到 | 版本端点 200 但**根文档** 404 | 等副本追平，**别重发** |
| 只是要查/改信任 | —— | 「Trusted Publisher」 |

**本机 `npm view` 会被镜像骗。** `.npmrc` 常指向国内镜像，包已经发了它还显示旧版本。判据只认 `registry.npmjs.org` 的 JSON。

## 二、改名：scope 一旦加上，三处模块说明符会断

本仓库 0.5.0 从 `dsh-magpie-creator` 改成 `@morning-start/dsh-magpie-creator`。改名不是改一行 `package.json`：

| 位置 | 为什么必须改 |
|---|---|
| `package.json` 的 `name` | 发布名 |
| `cordis.patch.yml` 的 `magpie-host.name` | 宿主按这个名字解析 bundle 行 |
| `cordis.patch.yml` 的 `magpie-tools.name` | **模块说明符**，`@scope/pkg/tools` |
| `cordis.patch.yml` 的 `createRequire(...).resolve('@scope/pkg/package.json')` | 同上，漏了 skill 目录就指空 |
| `checks.json` 里 `package-name` 那条 `equals` | 本仓库自检会把旧名判红 |

后三处是**模块说明符**，不是注释：漏一处，包装得上但工具或 skill 加载不出来。

**不用改的**（稳定标识，不是包身份）：

- 仓库 URL（仓库名没跟着变）
- 工具 id `magpie_*`、沙箱目录 `.dsh-magpie-creator`（那是用户已有的数据）
- release 资产名——生成的 workflow 用 `GITHUB_REF_NAME`，不拼包名

改完用沙箱验一遍：预设要能组合、没有 `broken`，`createRequire` 能解析到包。

## 三、引导：新包名的第一次

Trusted Publisher 只能配在**已经存在**的包上，所以新包绕不过本地发一次：

```bash
npm login                                  # 或环境变量里给 NODE_AUTH_TOKEN
npm publish --access public --provenance=false
```

两条都是硬要求，少一条就 403 / EUSAGE：

- 不写 `--access public` → 403（scope 下默认私有）
- 不写 `--provenance=false` → `EUSAGE: Automatic provenance generation not supported for provider: null`（本地没有 OIDC provider，npm 11 却想生成 provenance）

**代价要认**：这样发出来的版本 `_npmUser` 是你本人，**没有 provenance**，且补不回来。首版发完立刻配信任（见下）。

## 四、Trusted Publisher：每包一份，2FA 只能真人

```bash
npm trust github <包名> --file publish.yml --allow-publish --dry-run   # 先看
npm trust github <包名> --file publish.yml --allow-publish             # 真配
npm trust list <包名>                                                  # 核对，记下返回的 id
npm trust revoke <包名> --id=<id>                                      # 轮换/改名时用
```

`--file` 填仓库真实那个工作流文件名。本仓库是 `.github/workflows/publish.yml`，所以写 `publish.yml`；改文件名就必须 revoke 旧的、配新的。

规则（逐条实测）：

- `--file` **只是文件名**，必须 `.yml`/`.yaml`；传路径报 `must be just a file not a path`；
- `--repo` **可省**，取自 `package.json` 的 `repository`（不是 git remote），清单里没写才必须给；
- **至少一个权限标志**：`--allow-publish` / `--allow-stage-publish`（别名 `--allow-staged-publish`）；
- 需要**账号 2FA + 对包有写权限**；
- **信任是 per-package 的**：改了名，新名字要**重新配一遍**，旧的信任不跟过来；
- 成功返回 **201 Created**（不是 200）——脚本只把 200 当成功会误报失败。

**镜像会配错。** 本机 `.npmrc` 指向镜像时 npm 会警告 `may not support trusted publishing`，然后对着镜像配。必须显式 `--registry https://registry.npmjs.org`。

### 坑一：bypass-2FA 的 token 配不了信任

CI 常用的那种 `npm_` 开头、勾了 bypass 2FA 的 token，改信任会 403：

```
E403  Granular access tokens that bypass two-factor authentication
      may not perform this action.
```

它连 `npm trust list` 都读不了。能改信任的只有：网页登录得到的**会话 token**，或不勾 bypass 的 granular token + 当场给码。

### 坑二：非 TTY 拿不到授权链接

`npm trust` 的 2FA 走 npm 的 `otplease`，第一行是：

```js
if (!process.stdin.isTTY || !process.stdout.isTTY) throw err
```

agent / CI / 脚本里非 TTY，它直接抛 `EOTP`，并把链接**脱敏**成 `auth/cli/***`。两种做法：

| 做法 | 说明 |
|---|---|
| 浏览器表单 | npmjs.com → 这个包 → Settings → **Trusted Publisher** 填字段。最省事。 |
| 真终端 | 你本人的终端跑 `npm trust ...`，它打印完整链接、等你按 ENTER。 |

**绕过脱敏（agent 环境用）：** registry 返回的原文没脱敏，脱敏是 npm 输出层干的。直接调 registry 拿 `authUrl` + 轮询 `doneUrl` 即可：

```bash
# POST 到 /<pkg>/trust 不带 OTP 时，响应体里有 authUrl / doneUrl（未脱敏）
curl -s -X POST "https://registry.npmjs.org/<pkg>/trust" \
  -H 'npm-auth-type: web' -H 'npm-command: trust' -H 'npm-session: <任意hex>' \
  -H 'content-type: application/json' -d '<github 信任 body>'
# → 401 + {"authUrl":"https://www.npmjs.com/auth/cli/<id>","doneUrl":"..."}
# 让用户开 authUrl 完成 2FA，然后轮询 doneUrl 取票，再带上 npm-otp 头重发
```

**2FA 必须真人。** 安全密钥要插上触摸、指纹要按；程序注入的点击**不算**「用户激活」——页面停在原地、不报错也不前进。真实记录：两轮注入点击各等 5 分钟超时，用户亲手点的那一轮同一秒就收到票据。

### 核对信任是否真的建好（非交互环境）

`npm trust list` 也要 2FA，非交互环境走不通。改用**探测**：不带 OTP 再 POST 一次 `/trust`——信任已建好回 **200**，还需要授权回 **401 + authUrl**。

## 五、日常发版：tag → CI → OIDC

```bash
node scripts/release.mjs version . patch        # 只改 package.json 的 version
node scripts/release.mjs pack . --out ./tmp     # 打出 tarball，并列出真正进包的文件
git add package.json && git commit -m "chore(release): X.Y.Z"
git tag vX.Y.Z && git push origin HEAD && git push origin vX.Y.Z
```

`version` 只改那一个字段，**不提交、不打 tag**——打不打 tag 是人的决定，而 tag 才是发布的触发器。`pack` 用 `npm pack --json` 读 npm 自己的判定，不信 `package.json` 的 `files`：入口文件没进 tarball 时它直接失败，因为那种包就算发出去也加载不了。

之后什么都不用跑。判断成功看 registry，不看 CI 的绿勾：

```bash
curl -s "https://registry.npmjs.org/@scope%2fname/<version>" | jq '{user: ._npmUser, att: .dist.attestations}'
# 走 OIDC 时应为：
# {"user":{"name":"GitHub Actions","trustedPublisher":{"oidcConfigId":"<trust list 的 id>"}}, "att":{...}}
```

`oidcConfigId` 与 `npm trust list` 的 id 对得上，才是真的走了 OIDC。

**移动 tag 的唯一合法时机**：门禁就红了、npm 上没有这个版本、Release 也没建——即「没被任何人拿到」。一旦发布过，只能打新版本。

## 六、版本与标签

- `latest` 是别人 `npm i <name>` 装到的那个。**只有真正的稳定版才推到 `latest`。**
- 预发用 `next`：`npm publish --tag next`，装的人要显式 `@next`。别自造 `beta1` 这类名字。
- 改现成版本的标签：`npm dist-tag add <name>@<ver> latest`。**这一步要登录，CI 的 OIDC 票只覆盖 publish**，覆盖不了 dist-tag。
- 一个版本号**只能发一次**。发出去就改不了，只能发新版本。

## 七、发错了怎么办

| 情况 | 做法 | 不要做 |
|---|---|---|
| 版本内容有错 | 发补丁版本 | `npm unpublish`——会打断所有锁了版本的依赖 |
| 版本不该被安装 | `npm deprecate <name>@<ver> "原因"` | 删包 |
| 改了包名 | 新名字发一版 + `npm deprecate` 旧名指向新名 | 以为 npm 支持改名（它不支持） |
| 信任配错了 | `npm trust revoke` 再重配 | 留着旧条目 |

`deprecate` 是**声明**：装着的人仍能用，只是看到警告。这正是它比删除好的地方。

**改名后旧包的实测下场**：`npm deprecate <旧名> "<新名>"` 之后，曾出现过旧名**整包下架**（根文档只剩墓碑 `_id/name/time/_rev`，所有版本端点 404、`Unpublished on ...`）的意外。若你想旧名彻底消失，这是结果；若想它保留只是弃用，事后用根文档确认它还活着。无论哪种，**都不影响新名**。

## 八、报错反查

| 系统原文 | 真实原因 | 怎么办 |
|---|---|---|
| `E403 ... bypass two-factor authentication may not perform this action` | 用了 bypass-2FA token 改信任 | 网页会话，或浏览器表单 |
| `EUSAGE: Automatic provenance generation not supported for provider: null` | 本地发布却要生成 provenance | 加 `--provenance=false` |
| `404 Not Found - PUT .../<pkg>`（publish 时） | **不是包不存在**，是匿名发布 | 加 token，或配 Trusted Publisher |
| `cannot publish over the previously published versions` | 版本已在 registry | 改版本号发新的；别动旧 tag |
| `EOTP` + `auth/cli/***` | 非 TTY，npm 不给完整链接 | 真终端，或绕过脱敏调 registry（见坑二） |
| 版本端点 200 但根文档 404 | registry 副本延迟 | 等；用版本端点核对，别重发 |
| `0.0.0-stage` 占位出现 | npm 11 暂存发布的中转状态 | 等真版本落地，别重发 |
| 根文档只剩 `_id/name/time/_rev`，版本全 404 | 整包被下架（`Unpublished on ...`） | 确认是不是 deprecate 误伤；要留着就查时间点 |
| `publish` 成功但 npm 上查不到 | 输出被管道吞了退出码（`npm publish \| tee`） | 看产物：版本端点 |

**最后一条最值得记**：`npm publish | tee log` 的退出码是 `tee` 的，发布失败也会「成功」。判断发没发出去只看版本端点。

## 不要做

- 不要本地 `npm publish` 日常版本——没有 provenance，且版本与 tag 在推 tag 那一刻才对账。
- 不要把发布命令接进管道；`npm publish | tee log` 的退出码是 `tee` 的，失败也会「成功」。
- 不要用 `unpublish` 修内容问题；用 `deprecate` + 新版本。
- 不要在镜像 registry 上配 Trusted Publisher（npm 会警告 `may not support trusted publishing`）。
- 不要只信 CI 的绿勾；看 registry 的 `_npmUser` 与 `attestations`。
- 不要移动一个**已经被消费**的 tag。
- 不要指望 `npm trust` 在非 TTY 里能直接拿到链接——要么真终端，要么绕过脱敏调 registry。
