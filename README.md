# dsh-gomoku · 五子棋小憩

给 [DeepSeek Harness](https://github.com/deepseek-ai) Web 界面用的**悬浮五子棋**插件：点开左下角的棋盘按钮就能来一局，工作间隙不打断对话；带一个纯手写启发式的人机对手，会堵活三、会做双威胁。

![棋盘渲染](docs/board.png)

[English](README.en.md)

## 特性

- **悬浮不挡事**：棋盘浮在窗口左下角，收起后棋局保留，随时接着下
- **15×15 标准棋盘**：你执黑先行，五子连珠（横/竖/斜）即胜
- **三档难度**：`轻松` 偶尔走神但仍会堵五、`普通` 正常发挥、`认真` 额外计算双重威胁
- **基本操作**：悔棋（收回双方各一子）、重开、难度切换、胜负战绩（本地持久化，刷新不丢）
- **跟随宿主主题与语言**：界面只用 `--dsw-alias-*` 设计令牌，明暗主题自动适配；文案中英双语，随 DSH 语言切换

## 安装

### 方式一：插件页安装（推荐）

在 DSH Web 界面的**插件**页选择安装外部组合包，填入 GitHub 地址：

```
github:zhoujianbin/dsh-gomoku
```

> 取当前提交号后使用固定写法，DSH 才会把它当作「可更新」的 git 组合包：
>
> ```bash
> git ls-remote https://github.com/zhoujianbin/dsh-gomoku HEAD
> ```
>
> 然后把得到的 40 位提交号拼成 `github:zhoujianbin/dsh-gomoku#<提交号>`。分支写法 `github:zhoujianbin/dsh-gomoku` 也能安装，但 DSH 不提供一键更新。

### 方式二：让 Agent 安装

把这句话发给 DSH 里的 Agent：

> 从 GitHub 安装五子棋插件 `github:zhoujianbin/dsh-gomoku`

Agent 会调用 `plugin_manager` 的 `install_bundle` 完成安装。安装后刷新页面，左下角出现棋盘按钮即成功。

## 玩法

| 操作 | 说明 |
| --- | --- |
| 落子 | 点击交叉点，黑子先行 |
| 悔棋 ↺ | 收回你和 AI 各一子 |
| 重开 ⟳ | 保留战绩，重开一局 |
| 收起 × | 收起棋盘，棋局保留 |
| 难度 | 轻松 / 普通 / 认真 |

## AI 是怎么下棋的

没有大模型、没有神经网络，全部是手写启发式（约 300 行）：

1. **威胁分级**：把「成五 / 活四 / 冲四 / 活三 / 眠三 / 活二 / 眠二」量化成一张严格递减的分值表，高级威胁永远压过所有低级威胁之和。
2. **必胜必堵**：先检查自己能否立刻成五，再检查对方能否立刻成五，命中直接落子。
3. **候选点裁剪**：只扫棋子周围 2 格内的空点，但**强制收录**双方威胁最大的各 3 个点，保证窄搜索也不会漏掉必堵点。
4. **Alpha-Beta 搜索**：negamax + 剪枝，深度 2~4、迭代加深，每步预算 100~400ms；只采用完整跑完的那一层，避免超时给出坏棋。
5. **固定视角评估 + 双重威胁抬升**：从 AI 视角给局面打分，并识别「一子同时形成两条活三/冲四」的杀招。

难度不是单纯调深度：`轻松` 有 30% 概率走次优手（但成五和堵五永不随机），`认真` 才开启双重威胁识别。

## 开发

仓库即一个 DSH 插件包，无构建步骤，`client.js` 是浏览器端 ES 模块：

```bash
node test/selftest.cjs   # 规则、必胜必堵、悔棋、战绩持久化、完整对局
```

`client.js` 顶部的 `LEVELS` 可调难度参数：`depth`、`width`（候选宽度）、`budgetMs`（思考预算）、`double`（双威胁识别）、`careless`（走神概率）。

## 文件结构

| 文件 | 作用 |
| --- | --- |
| `client.js` | 规则、评估、搜索，以及渲染进 `shell.overlay` 的棋盘组件 |
| `index.js` | Host 半边（无 Host 行为） |
| `cordis.patch.yml` | 激活插件的 Loader 条目 |
| `locale/{zh,en}.json` | 插件管理页的标题与描述 |
| `icon.svg` | 原创棋盘图标 |
| `test/selftest.cjs` | 无浏览器依赖的回归测试 |

## 兼容性

面向 DeepSeek Harness Web / Desktop 的 Client 插件槽位（`shell.overlay`）与 locale 服务，使用标准 `--dsw-alias-*` 令牌。已在 DSH Desktop 上实测；插件以 `inject: ['slots', 'locale']` 声明依赖，避免语言服务注入时序变化导致的回退。

## 排错

**启用失败 / `Cannot find package '@local/gomoku'`**：这是 1.0.3 及更早发布版的缺陷——包的 Loader 行仍写着私有包名。请卸载后安装 1.0.4 或更高版本（安装 spec 见上），然后重启 DSH。

**安装时 `git ls-remote` 超时或 `ECONNRESET`**：网络无法直连 GitHub。请为 git 配置可用的代理，例如 `git config --global http.proxy socks5h://127.0.0.1:1080`（端口按你的代理调整）。

## 许可

[MIT](LICENSE)。图标与棋盘绘制为本仓库原创。
