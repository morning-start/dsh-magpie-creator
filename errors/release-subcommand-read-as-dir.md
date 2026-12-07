---
id: release-subcommand-read-as-dir
name: 子命令被当成目录名
title: 按文档敲 release.mjs version，报 ENOENT 找不到 version\package.json
cause: release.mjs 取第一个非 -- 开头的参数当包目录，所以 version 被解析成一个叫 version 的目录
matches:
  - "ENOENT: no such file or directory, open"
  - "release.mjs version"
location: scripts/release.mjs 的参数解析；调用方是 AGENTS.md 与 magpie-plugin-npm 技能
consequence: 文档里写着的发版第一步直接失败；若有人以为「报错是因为没装依赖」，会绕开这一步手工改版本号
fix: release.mjs 识别 version / pack 子命令；文档与技能改成真实存在的用法
since: 0.5.0
applies-to: [bundle]
severity: broken
check: none
---

# 子命令被当成目录名

## 什么时候会踩

按 `magpie-plugin-npm` 技能或 `AGENTS.md` 的发版步骤敲：

```sh
node scripts/release.mjs version . patch
```

得到：

```
Error: ENOENT: no such file or directory, open
  'E:\...\dsh-magpie-creator\version\package.json'
```

## 为什么

`release.mjs` 当时只有一种用法 `release.mjs <包目录>`，参数解析是「第一个不以 `--` 开头的就是目录」。`version` 不以 `--` 开头，于是被当成目录名，`join(dir, 'package.json')` 自然打不开。

值得注意的是报错信息里出现的是 `version\package.json` 而不是 `package.json`——**路径里多出来的那一段就是被误读的参数**，这是这类错误的通用信号。

## 为什么会有这条文档

`AGENTS.md` 的发布前清单要求跑「`release check` → `pack` → `rehearse`」，`magpie-plugin-npm` 技能也写了 `release.mjs version`。这些子命令当时**一个都不存在**，是照着一个还没实现的设计写的文档。

一条文档比代码走得快，就会变成一串永远失败的指令。

## 怎么修

`release.mjs` 现在认识两个子命令，同时保留裸用法：

```sh
node scripts/release.mjs .                      # 报告（旧用法，没变）
node scripts/release.mjs version . patch        # 只改 package.json 的 version
node scripts/release.mjs pack . --out ./tmp     # 打出 tarball 并列出真实内容
```

两条边界是刻意留的：

- `version` **不提交、不打 tag**。打 tag 才是发布触发器，那是人的决定，不该被一个改版本号的命令顺手做掉。
- `pack` 读 `npm pack --json` 的结果，不读 `package.json` 的 `files`。`files` 是声明，npm 的判定才是事实；入口文件没进 tarball 时 `pack` 直接失败。

## 一个同源坑（已一并处理）

`npm pack --json` 在 npm 11 返回的是**以包名为键的对象**，不是数组：

```json
{ "@scope/name": { "filename": "...", "files": [...] } }
```

旧代码按数组取 `[0]` 会得到 `undefined`，接着在 `.filename` 上崩。现在两种形状都读，npm 再升版本也不会把这个命令弄坏。

## 怎么避免同类问题

文档写下的命令，要么当场跑一遍，要么别写。这个仓库的做法是把它们钉进测试：`test/release.test.mjs` 里 `version` 和 `pack` 各有正例和反例，改坏了会红。