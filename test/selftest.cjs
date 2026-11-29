// Regression checks for the Gomoku client module. Run: node selftest.cjs
// The plugin's internal functions are reached through a temporary in-memory
// export; the shipped client.js itself stays free of test hooks.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = fs.existsSync(path.join(__dirname, 'client.js')) ? __dirname : path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
const probe = "      inject: ['slots', 'locale'],";
if (!source.includes(probe)) throw new Error('client.js no longer matches the expected shape');
const patched = source.replace(
  probe,
  `${probe}\n      __test: { SIZE, BLACK, WHITE, EMPTY, LEVELS, freshGame, playStone, chooseMove, undoPair, isWin, place, loadRecord, saveRecord, RECORD_KEY },`,
);

let captured = null;
const memory = new Map();
const localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
};
const window = { __ModuleLoader__: { load: ({ id, factory }) => (captured = { id, factory }) }, localStorage };
vm.runInNewContext(patched, { window, console, Date, Math, JSON, document: undefined, localStorage });
if (captured === null) throw new Error('module did not register through __ModuleLoader__');
const fakeReact = { createElement: () => null, useState: () => [null, () => {}], useRef: () => ({ current: null }), useCallback: (fn) => fn, useEffect: () => {} };
const plugin = captured.factory((name) => {
  if (name === 'react') return fakeReact;
  throw new Error(`unexpected require: ${name}`);
});
if (plugin.inject?.[0] !== 'slots' || plugin.inject?.[1] !== 'locale') throw new Error('locale must be a declared dependency');
if (typeof plugin.apply !== 'function') throw new Error('plugin contract changed');
const g = plugin.__test;

let failures = 0;
const check = (name, ok, detail) => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name}${detail === undefined ? '' : ` :: ${detail}`}`);
  }
};
const empty = () => new Array(g.SIZE * g.SIZE).fill(g.EMPTY);
const stonesOf = (board) => board.filter((cell) => cell !== g.EMPTY).length;

// Rules.
{
  let board = empty();
  for (const c of [3, 4, 5, 6]) board = g.place(board, 7, c, g.BLACK);
  check('four in a row is not a win', g.isWin(board, 7, 6, g.BLACK) === false);
  board = g.place(board, 7, 7, g.BLACK);
  check('five in a row wins', g.isWin(board, 7, 7, g.BLACK) === true);
}
{
  let board = empty();
  for (let k = 0; k < 5; k++) board = g.place(board, 2 + k, 3 + k, g.WHITE);
  check('diagonal five wins', g.isWin(board, 6, 7, g.WHITE) === true);
  board = empty();
  for (let k = 0; k < 5; k++) board = g.place(board, 2 + k, 11 - k, g.BLACK);
  check('anti-diagonal five wins', g.isWin(board, 6, 7, g.BLACK) === true);
}

// The assistant finishes its own five.
{
  let board = empty();
  for (const c of [4, 5, 6, 7]) board = g.place(board, 7, c, g.WHITE);
  board = g.place(board, 8, 8, g.BLACK);
  const move = g.chooseMove(board, g.WHITE, 'normal');
  const completes = move !== null && g.isWin(g.place(board, move.row, move.col, g.WHITE), move.row, move.col, g.WHITE);
  check('assistant takes the winning move', completes, JSON.stringify(move));
}

// The assistant blocks an immediate five on every level.
for (const level of ['easy', 'normal', 'hard']) {
  let board = empty();
  for (const c of [4, 5, 6, 7]) board = g.place(board, 7, c, g.BLACK);
  board = g.place(board, 8, 8, g.WHITE);
  const move = g.chooseMove(board, g.WHITE, level);
  const blocks = move !== null && move.row === 7 && (move.col === 3 || move.col === 8);
  check(`assistant blocks a five (${level})`, blocks, JSON.stringify(move));
}

// A live three must be answered: the player must not be able to win next.
for (const level of ['normal', 'hard']) {
  let board = empty();
  for (const c of [5, 6, 7]) board = g.place(board, 7, c, g.BLACK);
  board = g.place(board, 0, 0, g.WHITE);
  const move = g.chooseMove(board, g.WHITE, level);
  let danger = null;
  if (move !== null) {
    const after = g.place(board, move.row, move.col, g.WHITE);
    for (let row = 0; row < g.SIZE && danger === null; row++) {
      for (let col = 0; col < g.SIZE && danger === null; col++) {
        if (after[row * g.SIZE + col] !== g.EMPTY) continue;
        if (g.isWin(g.place(after, row, col, g.BLACK), row, col, g.BLACK)) danger = { row, col };
      }
    }
  }
  check(`assistant answers a live three (${level})`, move !== null && danger === null, JSON.stringify({ move, danger }));
}

// Undo removes the player's stone and the assistant's reply.
{
  let game = g.freshGame('normal');
  game = g.playStone(game, 7, 7, g.BLACK);
  game = g.playStone(game, 8, 8, g.WHITE);
  const undone = g.undoPair(game);
  check('undo clears both stones', stonesOf(undone.board) === 0 && undone.moves === 0 && undone.turn === g.BLACK);
}

// Full playouts stay legal, finish, and answer quickly on every level.
for (const level of ['easy', 'normal', 'hard']) {
  let game = g.freshGame(level);
  let turns = 0;
  let worst = 0;
  let illegal = false;
  while (game.status === 'playing' && turns < 225) {
    const player = game.turn;
    let row;
    let col;
    if (player === g.BLACK) {
      const free = [];
      for (let i = 0; i < game.board.length; i++) if (game.board[i] === g.EMPTY) free.push(i);
      if (free.length === 0) break;
      const pick = free[Math.floor(Math.random() * free.length)];
      row = Math.floor(pick / g.SIZE);
      col = pick % g.SIZE;
    } else {
      const started = Date.now();
      const move = g.chooseMove(game.board, g.WHITE, level);
      worst = Math.max(worst, Date.now() - started);
      if (move === null) {
        illegal = true;
        break;
      }
      row = move.row;
      col = move.col;
    }
    const next = g.playStone(game, row, col, player);
    if (next === game) {
      illegal = true;
      break;
    }
    game = next;
    turns++;
  }
  check(
    `playout finishes cleanly (${level})`,
    !illegal && game.status !== 'playing' && game.moves === turns,
    `status=${game.status} moves=${game.moves} turns=${turns} worstMs=${worst}`,
  );
  check(`assistant answers within 2s (${level})`, worst < 2000, `worstMs=${worst}`);
}

// The record survives a reload: saved values are read back and sanitized.
{
  g.saveRecord({ win: 3, loss: 2, draw: 1 });
  const restored = g.loadRecord();
  check(
    'record round-trips through storage',
    restored.win === 3 && restored.loss === 2 && restored.draw === 1,
    JSON.stringify(restored),
  );
  memory.set(g.RECORD_KEY, '{"win":-4,"loss":"x","draw":null}');
  const sanitized = g.loadRecord();
  check(
    'corrupt record is sanitized to zero',
    sanitized.win === 0 && sanitized.loss === 0 && sanitized.draw === 0,
    JSON.stringify(sanitized),
  );
  memory.set(g.RECORD_KEY, 'not json');
  const broken = g.loadRecord();
  check('unreadable record falls back safely', broken.win === 0 && broken.loss === 0 && broken.draw === 0);
  memory.clear();
}

// Activating the plugin must register the Chinese dictionary under its namespace;
// a locale fetched opportunistically used to silently skip this and fall back to English.
{
  const calls = { register: [], slotLocale: null, effectLabels: [] };
  const locale = {
    register: (ns, dicts) => {
      calls.register.push({ ns, dicts });
      return () => {};
    },
  };
  const ctx = {
    locale,
    effect: (fn, label) => {
      calls.effectLabels.push(label);
      const disposer = fn();
      return typeof disposer === 'function' ? disposer : () => {};
    },
    slots: {
      inject: (key, callback) => {
        callback();
        return () => {};
      },
      register: (options) => {
        calls.slotLocale = options.locale;
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  const registered = calls.register.find((entry) => entry.ns === 'gomoku');
  check('apply registers the gomoku namespace', registered !== undefined);
  check(
    'Chinese dictionary reaches the locale service',
    registered !== undefined && registered.dicts.zh?.['open'] === '来一局五子棋',
    JSON.stringify(registered?.dicts?.zh?.['open']),
  );
  check('slot entry uses the registered namespace', calls.slotLocale === 'gomoku', String(calls.slotLocale));
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
