---
id: stale-rule-watches-deleted-dir
name: 规则盯着已删除的目录
title: checks.json 里一条规则指向已删掉的 tools/，每次检查都抛 ENOENT 却没人发现
cause: 入口从 tools/index.js 合并到根 index.js 后，目录删了，但 no-console 规则的 root 还写着 tools
matches:
  - "no-console threw: ENOENT: no such file or directory, scandir"
  - "Every declared check passed"
location: checks.json 里 root 指向某个目录的规则
consequence: 那条规则实际上从没检查过任何代码，而汇总显示「全部通过」——失效的检查比没有检查更危险
fix: 规则改为 root "." + layers ["index.js"] 覆盖入口文件；规则数量要能被肉眼核对
since: 0.5.0
applies-to: [bundle]
severity: broken
check: no-console
---

# 规则盯着已删除的目录

## 症状

`dsh_project_check` 报出这样的 warn：

```
27 pass, 1 warn, 0 fail
WARN tools-log-nothing: no-console threw:
  ENOENT: no such file or directory, scandir '...\dsh-magpie-creator\tools'
Every declared check passed.
```

最后那句 `Every declared check passed` 是**错的**：有一条规则抛异常，它被算成 warn，而汇总仍然说全部通过。

## 怎么来的

这个仓库曾经有两个入口：根 `index.js`（Host 行占位）和 `tools/index.js`（7 个工具）。`checks.json` 里两条 `no-console` 规则分别盯着 `lib` 和 `tools`：

```json
{ "id": "tools-log-nothing", "type": "no-console", "root": "tools", "level": "warn" }
```

后来 Host 行被删掉，两个入口合并成根 `index.js`，`tools/` 目录整个删除了——**规则没跟着改**。

## 为什么危险

- 规则抛 ENOENT，不是 fail，是 warn。0 fail 的结论看起来依旧漂亮。
- 一个 `root` 不存在的规则，检查集是空的。空集合永远通过。
- 所以这条规则从合并那天起就没检查过任何东西，而报告一直在说「通过」。

**失效的检查比没有检查更糟**：没有检查时你知道自己没查，失效的检查让你以为查过了。

## 怎么修

`no-console` 没有 `include` 字段，`root` 下会被整个递归扫描。所以不能写 `root: "."` 了事——那会把 `scripts/` 也扫进去，而命令行脚本本来就该打印输出。

正确写法是用 `layers` 限定，它按相对路径的第一段匹配，对根文件恰好就是文件名：

```json
{
  "id": "entry-logs-nothing",
  "type": "no-console",
  "root": ".",
  "layers": ["index.js"],
  "level": "warn"
}
```

实测三种写法的行为（探针在 `tmp/` 里跑过）：

| 配置 | 结果 |
|---|---|
| `root "."` + `layers ["index.js"]` | pass（只查入口，不碰 `scripts/`） |
| `root "."` 无 layers | fail：把 `lib/a.mjs`、`scripts/s.mjs` 都算了进来 |
| `root "lib"` | fail：只覆盖 `lib` |

## 怎么确认规则真的在查

改完不能只看「没报错」。往被检查的文件里投一个违规，确认它会被抓到，再还原：

```powershell
Add-Content index.js "console.log('probe')"
# → warn | console logging in: ./index.js
```

抓到之后删掉探针，规则回到 pass。**只有看到它红过一次，才能相信它的绿。**

## 通用判据

任何 `root` / `path` 指向文件的规则，写完之后先确认那个路径还在。这个仓库的 `dsh_project_check` 会把 ENOENT 以 `threw:` 的形式列出来——看到 `threw:` 就当 fail 处理，不要因为它是 warn 就跳过。