---
id: patch-scope-indent
name: 预设被误判成 Host 行
title: 只覆盖一个预设的 bundle，被报成在每个模式里加载
cause: 检查器按缩进判断「是否还在 insert 块里」；`- insert:` 的子项恰好在 4 格缩进，于是预设行本身被当成 Host 级行
matches:
  - "Host-level row(s) mount in every session, whatever its preset"
  - "override one preset and append the rows inside it if this plugin exists for that preset only"
location: cordis.patch.yml；判定在 dsh-plugin-creator 的 lib/bundle-check.js 的 checkPatchScope
consequence: 一个只挂进单个预设的 bundle 被报 warn，作者被引导去复制整个 preset-cordis，那不是它要的修法
fix: 判定改为按嵌套结构（insert 的直接子项）而不是缩进宽度；dsh-plugin-creator 0.7.0 已修，见下方「修法」
since: dsh-plugin-creator 0.7.0
applies-to: [bundle]
severity: noisy
check: none
---

# 预设被误判成 Host 行

## 什么时候会踩

`cordis.patch.yml` 里用 `- insert:` 包住一个预设覆盖行，也就是这种写法：

```yaml
- insert:
    - id: preset-magpie
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: magpie
        plugins:
          - id: magpie-tools
            name: '@morning-start/dsh-magpie-creator'
```

`dsh_plugin_check` 会报：

```
WARN patch-scope: Host-level row(s) mount in every session, whatever its preset: preset-magpie
```

## 为什么是误报

这条规则要回答的是「哪些行在每个会话里都加载」。Host 级行的定义是**不在任何预设内部**的行，这由嵌套决定，不由缩进宽度决定。旧实现是：

```js
if (row[1].length <= '    '.length) pendingInsert = false   // 缩进 <= 4 就算离开了 insert 块
```

`insert:` 的两种常见写法，子项缩进不同：

| 写法 | `insert:` 缩进 | 子项缩进 | 旧判定 |
|---|---|---|---|
| `  - insert:` | 2 | 4 | 子项缩进 4 → 判为「已离开」→ 误报 |
| `- insert:` | 0 | 4 | 与上同，仍误报 |
| `- id: preset-x`（不包 insert） | — | 0 | 正确 |

所以关键是**同一个 bundle 只因为多缩进两个空格就红**。creator 自己的 `cordis.patch.yml` 恰好没有踩到，是因为它的结构让循环提前退出了——靠的是运气，不是逻辑。

## 为什么要当回事

误报比漏报更容易造成长期损害，因为它教人做错事。要让这条警告消失，最直接的诱因就是把整个 `preset-cordis` 逐字复制进 patch，让行缩进变浅。那是另一套错误：patch 不深合并，复制整段意味着 DSH 升级后必须重拷。

## 怎么修

判定改成按结构：`insert:` 后面第一个 `- id:` 的缩进就是这一层列表的缩进，**缩进与之相等的行才是被插入项**，更深的是该项自己的 config（预设的 plugins 列表）。另外，`name` 是 `@deepseek-ai/dsh-agent-preset` 的行永远不是 Host 级——它声明一个模式，不往任何模式里挂东西。

上游修好后，这两种写法得到同一个结论，并且新增了两条回归用例：

- `a preset inserted at indent 4 is not Host level`（正例）
- `a non-preset row inserted at indent 4 is Host level`（反例，必须先红）

## 怎么自己判

不用信检查器，直接看 patch 的顶层。一个正确的「只挂一个预设」的 patch，**顶层只有一个 `- insert:`**：

```powershell
node -e "const t=require('fs').readFileSync('cordis.patch.yml','utf8').split(/\r?\n/);t.forEach((l,i)=>{if(/^\s*-\s+(id|insert):/.test(l))console.log((i+1)+' |'+l+'|')})"
```

如果第一行是 `1 |- insert:|`（0 缩进），它下面那一行 `- id: preset-xxx` 就是预设覆盖行，不是 Host 行。真正的 Host 行会是一个**顶层的** `- id:`，与 `- insert:` 齐平。