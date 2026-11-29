# dsh-gomoku · Gomoku break

A floating five-in-a-row board for the [DeepSeek Harness](https://github.com/deepseek-ai) Web UI: open it from the board button in the lower-left corner, play a quick game between tasks, and keep the conversation running. It ships with a hand-written heuristic opponent that blocks live threes and builds double threats.

![Board render](docs/board.png)

[中文说明](README.md)

## Features

- **Floats out of the way**: the board sits over the lower-left corner; collapsing it keeps the position for later
- **15×15 board**: you play black and move first; five in a row (any direction) wins
- **Three levels**: `Easy` occasionally settles for a decent move (but never misses a five), `Normal` plays its ranking, `Hard` additionally weighs double threats
- **Basics**: undo (takes back your stone and the reply), restart, level switch, and a win/loss record persisted locally across reloads
- **Host theme and locale**: styled only with `--dsw-alias-*` tokens so light and dark themes both work; UI text follows the DSH language (Chinese / English)

## Install

### From the Plugins page (recommended)

In the DSH Web UI, open the **Plugins** page, choose to install an external bundle, and enter the GitHub spec:

```
github:zhoujianbin/dsh-gomoku
```

> To keep DSH able to update the bundle, pin a full commit. Get the current one:
>
> ```bash
> git ls-remote https://github.com/zhoujianbin/dsh-gomoku HEAD
> ```
>
> then use `github:zhoujianbin/dsh-gomoku#<sha>`. The branch form
> `github:zhoujianbin/dsh-gomoku` also installs, but DSH will not offer one-click updates.

### By asking your agent

Send this to the agent in DSH:

> Install the Gomoku plugin from GitHub: `github:zhoujianbin/dsh-gomoku`

The agent calls `plugin_manager` with `install_bundle`. Refresh the page afterwards; the board button appears in the lower-left corner.

## Playing

| Action | Meaning |
| --- | --- |
| Place | Click an intersection; black moves first |
| Undo ↺ | Takes back your last stone and the reply |
| Restart ⟳ | New game, record kept |
| Collapse × | Hide the board, keep the position |
| Level | Easy / Normal / Hard |

## How the opponent works

No LLM and no neural network — roughly 300 lines of heuristic code:

1. **Threat ranking**: five / open four / four / open three / blocked three / open two / blocked two get a strictly decreasing score table, so a higher threat always outweighs every lower threat combined.
2. **Win and block first**: take an immediate five, else block the opponent's five, before anything else.
3. **Candidate pruning**: only empty spots within two cells of a stone are scanned, but the three strongest spots for each side are always kept, so a narrow search never misses a forced answer.
4. **Alpha-beta search**: negamax with pruning, depth 2–4 with iterative deepening and a 100–400 ms budget; only a completed depth may decide the move, so a timed-out search never replaces a sound choice.
5. **Fixed-view evaluation and double-threat lifting**: positions are scored from the AI's viewpoint, and a move that builds two forcing lines at once is recognised as a near-win.

Difficulty is behavioural rather than only deeper: `Easy` takes a suboptimal-but-reasonable move 30% of the time (never for a five or a block), and only `Hard` enables double-threat awareness.

## Development

The repository *is* the plugin package; there is no build step, and `client.js` is the browser ES module.

```bash
node test/selftest.cjs   # rules, forced moves, undo, record persistence, full playouts
```

Tune difficulty through `LEVELS` at the top of `client.js`: `depth`, `width` (candidate breadth), `budgetMs`, `double` (double-threat awareness), `careless` (chance of a non-best move).

## Layout

| File | Role |
| --- | --- |
| `client.js` | Rules, evaluation, search, and the board rendered into `shell.overlay` |
| `index.js` | Host half (no host behaviour) |
| `cordis.patch.yml` | Loader row that activates the bundle |
| `locale/{zh,en}.json` | Plugin Manager title and description |
| `icon.svg` | Original board icon |
| `test/selftest.cjs` | Regression tests with no browser dependency |

## Compatibility

Targets the DeepSeek Harness Client plugin slot `shell.overlay` and the locale service, using only `--dsw-alias-*` design tokens. Verified on DSH Desktop. The plugin declares `inject: ['slots', 'locale']`, which keeps it on the Chinese dictionary even when the locale service becomes available later during activation.

## Troubleshooting

**Activation fails with `Cannot find package '@local/gomoku'`**: that is a defect in 1.0.3 and earlier — the bundle's Loader row still named the private package. Uninstall it, install 1.0.4 or newer with the spec above, and restart DSH.

**`git ls-remote` times out or resets during install**: the network cannot reach GitHub directly. Point git at a working proxy, for example `git config --global http.proxy socks5h://127.0.0.1:1080` (adjust the port).

## License

[MIT](LICENSE). The icon and board artwork are original to this repository.
