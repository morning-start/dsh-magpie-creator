# errors/ — 已知错误

这里只放**踩过的坑**：做错了什么、系统原话是什么、怎么修。

每条是一个 markdown 文件，开头是一张六字段卡片，后面是机制说明。

## 放什么，不放什么

判据只有一句：**能不能写出 `matches`（系统原文，英文）？**

| 你手上的东西 | 放哪儿 |
|---|---|
| 「我这么写，系统报了这句」 | **这里** |
| 「发版应该这么做」「目录该怎么排」 | `AGENTS.md` 或 `docs/` |
| 「这个角色该怎么想」 | `skills/<name>/SKILL.md` |
| 「能扫源码给出 pass/fail 的规则」 | `checks.json` |

一条流程也可以被检查守着，但它的说明不是错误卡片。`release-subcommand-read-as-dir` 就是边界样本：它记的是「照着文档敲，报了 ENOENT」，不是「发版流程有几步」。

## 卡片字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 必须等于文件名（去掉 `.md`） |
| `name` | 是 | 一句话，给人看的 |
| `title` | 是 | 更完整的一行 |
| `cause` | 是 | 为什么会这样，一句话 |
| `matches` | 是 | **系统实际打印的英文原文**，不是描述。中文在这里会被判为「摘要，不可搜索」 |
| `location` | 是 | 该去哪里改 |
| `consequence` | 是 | 不修的后果 |
| `fix` | 是 | 怎么修 |
| `severity` | 是 | `fatal` / `broken` / `noisy` |
| `check` | 是 | 抓到它的规则类型；没有对应规则就写 `none` |
| `since` | 否 | 从哪个版本开始出现 |
| `applies-to` | 否 | `plugin` / `bundle` 等 |

## 现在的条目

| 卡片 | 症状 |
|---|---|
| [patch-scope-indent](patch-scope-indent.md) | 只覆盖一个预设的 bundle，被报成在每个模式里加载（误报） |
| [release-subcommand-read-as-dir](release-subcommand-read-as-dir.md) | 按文档敲 `release.mjs version`，报 ENOENT |
| [stale-rule-watches-deleted-dir](stale-rule-watches-deleted-dir.md) | 规则盯着已删除的目录，抛 ENOENT 却显示「全部通过」 |

## 写新卡片的顺序

1. 先搜一遍这里有没有重复；
2. 把系统原文**逐字**粘进 `matches`（不要翻译、不要改写）；
3. 写「为什么」和「怎么修」，能给出实测证据就给出；
4. 有对应规则的话，确认那条规则真的会红——**没红过的检查不算检查**。