window.__ModuleLoader__.load({
  id: 'dsh-gomoku',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /* ------------------------------------------------------------------ *
     * Game model: pure functions over a flat board.
     * 0 = empty, 1 = black (the player), 2 = white (the assistant).
     * ------------------------------------------------------------------ */

    const SIZE = 15; // board side
    const NEED = 5; // stones in a row to win
    const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
    const EMPTY = 0;
    const BLACK = 1;
    const WHITE = 2;
    const WIN = 1000000;
    const EMPTY_BOARD = Object.freeze(new Array(SIZE * SIZE).fill(EMPTY));

    /* ------------------------------------------------------------------ *
     * Opponent: threat checks, then an iterative-deepening search.
     * ------------------------------------------------------------------ */

    const LEVELS = {
      easy: { label: 'level.easy', depth: 2, width: 5, budgetMs: 100, careless: 0.3 },
      normal: { label: 'level.normal', depth: 2, width: 7, budgetMs: 200 },
      hard: { label: 'level.hard', depth: 4, width: 8, budgetMs: 400, double: true },
    };

    const other = (player) => (player === BLACK ? WHITE : BLACK);
    const inside = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;
    const at = (board, row, col) => board[row * SIZE + col];

    /**
     * Threats ranked by what they force, each level far above everything below it:
     * a five ends the game, an open four cannot be blocked, a four must be blocked,
     * an open three forces an answer, and a plain three is only a start.
     */
    const T = { five: 1000000, openFour: 400000, four: 120000, openThree: 40000, three: 12000, openTwo: 1500, two: 300 };

    /** Run length through (row, col) for `player` along one direction, and which two sides still allow growing it. */
    function lineOf(board, row, col, dr, dc, player) {
      let count = 1;
      const open = [false, false];
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? 1 : -1;
        for (let k = 1; k < NEED; k++) {
          const r = row + dr * k * sign;
          const c = col + dc * k * sign;
          if (!inside(r, c)) break;
          const cell = at(board, r, c);
          if (cell === player) {
            count++;
            continue;
          }
          if (cell === EMPTY) open[side] = true;
          break;
        }
      }
      return { count, open: (open[0] ? 1 : 0) + (open[1] ? 1 : 0) };
    }

    /** Ranked value of one line for `player`; 0 when the line cannot grow. */
    function lineValue(count, open) {
      if (count >= NEED) return T.five;
      if (open === 0) return 0;
      if (count === 4) return open === 2 ? T.openFour : T.four;
      if (count === 3) return open === 2 ? T.openThree : T.three;
      if (count === 2) return open === 2 ? T.openTwo : T.two;
      return open === 2 ? 16 : 4;
    }

    /** Rank of the best threat `player` would create by playing (row, col). */
    function rankAt(board, row, col, player) {
      let best = 0;
      let strong = 0;
      for (const [dr, dc] of DIRS) {
        const line = lineOf(board, row, col, dr, dc, player);
        const value = lineValue(line.count, line.open);
        if (value > best) best = value;
        if (line.count >= 3 && line.open > 0) strong++;
      }
      if (best === 0) return 0;
      if (best >= T.openFour) return T.five;
      if (best === T.four) return strong >= 2 ? T.openFour : T.four;
      if (best === T.openThree) return strong >= 2 ? T.four : T.openThree;
      if (best === T.three) return strong >= 2 ? T.openThree : T.three;
      return best;
    }

    /** True when (row, col) would build two forcing lines for `player` at once. */
    function isDoubleThreat(board, row, col, player) {
      let strong = 0;
      for (const [dr, dc] of DIRS) {
        const line = lineOf(board, row, col, dr, dc, player);
        if (line.count >= 3 && line.open > 0) strong++;
      }
      return strong >= 2;
    }

    /** True when placing at (row, col) for `player` completes NEED in a row. */
    function isWin(board, row, col, player) {
      for (const [dr, dc] of DIRS) {
        if (lineOf(board, row, col, dr, dc, player).count >= NEED) return true;
      }
      return false;
    }

    /** Board with (row, col) set to `player`; returns the same array when the cell is taken. */
    function place(board, row, col, player) {
      if (!inside(row, col) || at(board, row, col) !== EMPTY) return board;
      const next = board.slice();
      next[row * SIZE + col] = player;
      return next;
    }

    const NEIGHBORHOOD = (() => {
      const cells = [];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          if (dr !== 0 || dc !== 0) cells.push([dr, dc]);
        }
      }
      return cells;
    })();

    function hasNeighbor(board, row, col) {
      for (const [dr, dc] of NEIGHBORHOOD) {
        const r = row + dr;
        const c = col + dc;
        if (inside(r, c) && at(board, r, c) !== EMPTY) return true;
      }
      return false;
    }

    /** Empty spots next to stones, with the best threat each side would create there. */
    function scan(board, me, doubles) {
      const foe = other(me);
      const spots = [];
      for (let row = 0; row < SIZE; row++) {
        for (let col = 0; col < SIZE; col++) {
          if (at(board, row, col) !== EMPTY || !hasNeighbor(board, row, col)) continue;
          const mine = rankAt(board, row, col, me);
          const theirs = rankAt(board, row, col, foe);
          const spot = { row, col, mine, theirs, score: mine + theirs, double: false };
          if (doubles) spot.double = isDoubleThreat(board, row, col, me) || isDoubleThreat(board, row, col, foe);
          spots.push(spot);
        }
      }
      return spots;
    }

    /**
     * Search front. The opponent's strongest threats are always included — that is
     * where a four or an open three would be finished — then our own best spots,
     * then the best of the rest. Ordering is strongest-threat-first, so a narrow
     * search still sees every forced answer.
     */
    function candidates(board, me, limit, doubles) {
      const spots = scan(board, me, doubles);
      const threat = (spot) => Math.max(spot.mine, spot.theirs);
      const picked = [];
      const add = (spot) => {
        if (picked.length < limit && !picked.includes(spot)) picked.push(spot);
      };
      for (const spot of [...spots].sort((a, b) => b.theirs - a.theirs).slice(0, 3)) add(spot);
      for (const spot of [...spots].sort((a, b) => b.mine - a.mine).slice(0, 3)) add(spot);
      for (const spot of [...spots].sort((a, b) => threat(b) - threat(a))) add(spot);
      return picked;
    }

    /**
     * Static evaluation from `me`'s point of view. Threats decide the position
     * first: a five or a four either side could create next dominates. Behind
     * that, the side with more live stones developing into threats is ahead, and
     * (at the stricter levels) a spot that builds two forcing lines is a win.
     * `view` fixes the side the score is reported for, so a position can be judged
     * after the turn passes.
     */
    function evaluate(board, me, doubles, view) {
      const viewer = view ?? me;
      let myBest = 0;
      let theirBest = 0;
      let myPotential = 0;
      let theirPotential = 0;
      let myDouble = false;
      let theirDouble = false;
      for (const spot of scan(board, me, doubles)) {
        if (spot.mine > myBest) myBest = spot.mine;
        if (spot.theirs > theirBest) theirBest = spot.theirs;
        myPotential += spot.mine;
        theirPotential += spot.theirs;
        if (spot.double) {
          if (spot.mine > spot.theirs && spot.mine >= T.three) myDouble = true;
          if (spot.theirs >= spot.mine && spot.theirs >= T.three) theirDouble = true;
        }
      }
      const doubleValue = T.four * 0.9;
      const myPosition = (myDouble ? doubleValue : 0) + myBest + Math.min(myPotential, T.four);
      const theirPosition = (theirDouble ? doubleValue : 0) + theirBest + Math.min(theirPotential, T.four);
      const score = myPosition - Math.max(theirPosition - myPosition, 0);
      return viewer === me ? score : -score;
    }

    /**
     * Negamax with alpha-beta pruning, always scored from `stats.view`'s side so a
     * threat built by one move is not lost when the turn passes. Nodes return the
     * value from the mover's point of view; the root negates once.
     */
    function search(board, me, depth, alpha, beta, deadline, stats) {
      const sign = me === stats.view ? 1 : -1;
      if (depth === 0) return sign * evaluate(board, me, stats.doubles, stats.view);
      if (Date.now() > deadline) {
        stats.aborted = true;
        return sign * evaluate(board, me, stats.doubles, stats.view);
      }
      const moves = candidates(board, me, stats.width, stats.doubles);
      if (moves.length === 0) return sign * evaluate(board, me, stats.doubles, stats.view);
      let best = -Infinity;
      for (const move of moves) {
        const placed = place(board, move.row, move.col, me);
        const value = isWin(placed, move.row, move.col, me)
          ? sign * (WIN - (stats.maxDepth - depth))
          : -search(placed, other(me), depth - 1, -beta, -alpha, deadline, stats);
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    }

    /** The assistant's move: win now, else block a five, else search. */
    function chooseMove(board, me, level) {
      const settings = LEVELS[level] ?? LEVELS.normal;
      const foe = other(me);
      const doubles = settings.double === true;
      const spots = scan(board, me, doubles);
      if (spots.length === 0) {
        const row = Math.floor(SIZE / 2);
        const col = Math.floor(SIZE / 2);
        return at(board, row, col) === EMPTY ? { row, col } : null;
      }
      for (const spot of spots) {
        if (isWin(place(board, spot.row, spot.col, me), spot.row, spot.col, me)) return spot;
      }
      for (const spot of spots) {
        if (isWin(place(board, spot.row, spot.col, foe), spot.row, spot.col, foe)) return spot;
      }

      // Nothing to answer and only the player's first stone on the board: stay
      // near it instead of opening on the same fixed point every game.
      let stones = 0;
      for (const cell of board) if (cell !== EMPTY) stones++;
      if (stones === 1) {
        const near = spots.filter((spot) => spot.theirs >= T.two || spot.mine >= T.two);
        const pool = near.length > 0 ? near : spots;
        return pool[Math.floor(Math.random() * pool.length)];
      }

      const deadline = Date.now() + settings.budgetMs;
      const moves = candidates(board, me, settings.width, doubles);
      let best = moves[0];
      // The easy level sometimes settles for a decent move instead of the best,
      // so a casual game is winnable without it ever missing a five in a row.
      if (settings.careless !== undefined && Math.random() < settings.careless) {
        const pool = moves.slice(0, Math.max(2, Math.ceil(moves.length / 2)));
        return pool[Math.floor(Math.random() * pool.length)];
      }
      // Iterative deepening: only a completed depth may decide the move, so a
      // timed-out deeper search never replaces a sound shallower choice.
      for (let depth = 2; depth <= settings.depth; depth += 2) {
        const stats = { width: settings.width, maxDepth: depth, aborted: false, values: new Map(), doubles, view: me };
        let alpha = -WIN;
        let bestMoves = [];
        let bestValue = -Infinity;
        for (const move of moves) {
          const placed = place(board, move.row, move.col, me);
          const value = isWin(placed, move.row, move.col, me)
            ? WIN
            : -search(placed, foe, depth - 1, -WIN, -alpha, deadline, stats);
          stats.values.set(move, value);
          if (value > bestValue) {
            bestValue = value;
            bestMoves = [move];
          } else if (value === bestValue) {
            bestMoves.push(move);
          }
          if (stats.aborted) break;
          if (value > alpha) alpha = value;
        }
        if (stats.aborted && depth > 2) break;
        if (bestMoves.length > 0) {
          // Keep one forced answer when a single move is clearly best; otherwise
          // vary between near-equal moves so games do not repeat themselves.
          // Only scores at or above the final alpha are exact; the rest are bounds
          // and cannot be near-best anyway.
          const threshold = Math.max(bestValue - Math.abs(bestValue) * 0.01, bestValue - 1);
          const near = [];
          for (const move of bestMoves) {
            const value = stats.values.get(move);
            if (value !== undefined && value >= alpha && value >= threshold) near.push(move);
          }
          best = near.length > 1 ? near[Math.floor(Math.random() * near.length)] : bestMoves[0];
        }
        if (stats.aborted || bestValue >= WIN - 100) break;
      }
      return best;
    }

    function freshGame(level, record) {
      return {
        board: EMPTY_BOARD,
        turn: BLACK,
        status: 'playing', // 'playing' | 'win' | 'draw'
        winner: EMPTY,
        level: level ?? 'normal',
        last: -1,
        record: record ?? { win: 0, loss: 0, draw: 0 },
        moves: 0,
      };
    }

    /** Apply one stone and settle the resulting status and record. */
    function playStone(game, row, col, player) {
      const board = place(game.board, row, col, player);
      if (board === game.board) return game;
      const index = row * SIZE + col;
      const next = { ...game, board, last: index, moves: game.moves + 1 };
      if (isWin(board, row, col, player)) {
        next.status = 'win';
        next.winner = player;
        next.record = player === BLACK
          ? { ...game.record, win: game.record.win + 1 }
          : { ...game.record, loss: game.record.loss + 1 };
        return next;
      }
      if (next.moves >= SIZE * SIZE) {
        next.status = 'draw';
        next.record = { ...game.record, draw: game.record.draw + 1 };
        return next;
      }
      next.turn = other(player);
      return next;
    }

    /** Take back the player's last stone together with the assistant's reply. */
    function undoPair(game) {
      if (game.status !== 'playing' || game.turn !== BLACK || game.moves === 0) return game;
      const board = game.board.slice();
      let blackIndex = -1;
      for (let i = board.length - 1; i >= 0; i--) {
        if (board[i] === BLACK) {
          blackIndex = i;
          break;
        }
      }
      if (blackIndex < 0) return game;
      let removed = 0;
      for (let i = board.length - 1; i >= 0 && removed < 2; i--) {
        if (i === blackIndex) {
          board[i] = EMPTY;
          removed++;
        } else if (i > blackIndex && board[i] === WHITE) {
          board[i] = EMPTY;
          removed++;
        }
      }
      let last = -1;
      for (let i = board.length - 1; i >= 0; i--) {
        if (board[i] !== EMPTY) {
          last = i;
          break;
        }
      }
      return { ...game, board, turn: BLACK, last, moves: game.moves - removed };
    }

    /* ------------------------------------------------------------------ *
     * View
     * ------------------------------------------------------------------ */

    /** One cell: a click target on an intersection that may hold a stone. */
    function Cell({ row, col, value, last, onPlay, disabled, stoneSize, active }) {
      const stone = value === BLACK ? 'black' : value === WHITE ? 'white' : null;
      return h('button', {
        type: 'button',
        className: 'gomoku-cell',
        'aria-label': `${row + 1}-${col + 1}`,
        'data-last': last ? 'true' : undefined,
        onClick: active ? () => onPlay(row, col) : undefined,
        disabled: !active || disabled || stone !== null,
        children: stone === null
          ? null
          : h('span', {
            className: `gomoku-stone gomoku-stone-${stone}`,
            style: { width: `${stoneSize}px`, height: `${stoneSize}px` },
          }),
      });
    }

    /**
     * Board grid plus its lines. Lines sit at i × cell; the cell grid is offset by
     * half a cell so each cell's center lands exactly on a line crossing, and the
     * row/column around the edge supplies the half-cell margin.
     */
    function Board({ game, onPlay, label }) {
      const wrapRef = React.useRef(null);
      const [cellSize, setCellSize] = React.useState(0);

      React.useEffect(() => {
        const element = wrapRef.current;
        if (element === null || typeof ResizeObserver === 'undefined') return undefined;
        const measure = () => {
          // The board sits 1px inside its wrap. A cell is one unit, the grid of
          // centers is SIZE + 1 units wide, and the board leaves another half cell
          // of playable margin on every side so edge stones are never clipped.
          const inner = element.clientWidth - 2;
          const size = inner > 0 ? inner / (SIZE + 2) : 0;
          setCellSize((previous) => (Math.abs(previous - size) > 0.25 ? size : previous));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
      }, []);

      const grid = SIZE;
      const span = cellSize * (SIZE - 1);
      const stoneSize = cellSize > 0 ? Math.round(cellSize * 0.86) : 0;
      const disabled = game.status !== 'playing' || game.turn !== BLACK;

      // Cell (row, col) is a full cell box centred on intersection (row, col). The
      // grid of centers is inset by one cell on every side, so the OUTERMOST line
      // keeps half a cell of board between it and the edge (a stone there stays
      // whole). All values are pixels from the same measurement as the lines.
      const margin = cellSize;
      const cellsStyle = cellSize > 0
        ? {
          left: `${margin - cellSize / 2}px`,
          top: `${margin - cellSize / 2}px`,
          width: `${cellSize * SIZE}px`,
          height: `${cellSize * SIZE}px`,
          gridTemplateColumns: `repeat(${grid}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${grid}, minmax(0, 1fr))`,
        }
        : {
          gridTemplateColumns: `repeat(${grid}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${grid}, minmax(0, 1fr))`,
        };

      const cells = [];
      for (let row = 0; row < SIZE; row++) {
        for (let col = 0; col < SIZE; col++) {
          cells.push(h(Cell, {
            key: `${row}:${col}`,
            row,
            col,
            value: game.board[row * SIZE + col],
            last: game.last === row * SIZE + col,
            onPlay,
            disabled,
            stoneSize,
            active: true,
          }));
        }
      }

      const marks = [];
      if (cellSize > 0) {
        for (let i = 0; i < SIZE; i++) {
          const position = cellSize * i;
          marks.push(h('div', {
            key: `v${i}`,
            className: 'gomoku-line v',
            style: { left: `${position}px`, top: 0, height: `${span}px` },
          }));
          marks.push(h('div', {
            key: `h${i}`,
            className: 'gomoku-line h',
            style: { top: `${position}px`, left: 0, width: `${span}px` },
          }));
        }
        const dot = Math.max(4, Math.round(cellSize * 0.24));
        for (const [row, col] of [[3, 3], [3, 11], [7, 7], [11, 3], [11, 11]]) {
          marks.push(h('div', {
            key: `star-${row}-${col}`,
            className: 'gomoku-star',
            style: {
              left: `${cellSize * col}px`,
              top: `${cellSize * row}px`,
              width: `${dot}px`,
              height: `${dot}px`,
            },
          }));
        }
      }

      return h('div', {
        className: 'gomoku-board-wrap',
        ref: wrapRef,
        children: h('div', {
          className: 'gomoku-board',
          role: 'grid',
          'aria-label': label,
          children: [
            h('div', { key: 'lines', className: 'gomoku-lines', 'aria-hidden': 'true', children: marks }),
            h('div', {
              key: 'cells',
              className: 'gomoku-cells',
              style: cellsStyle,
              children: cells,
            }),
          ],
        }),
      });
    }

    function stoneFace(game) {
      if (game.status === 'win') return game.winner === BLACK ? 'face.win' : 'face.loss';
      if (game.status === 'draw') return 'face.draw';
      if (game.turn === WHITE) return 'face.thinking';
      return game.moves === 0 ? 'face.start' : 'face.yourTurn';
    }

    /** The floating board. */
    function GamePanel({ t }) {
      const [game, setGame] = React.useState(() => store.game);
      const [open, setOpen] = React.useState(() => store.open);
      const [thinking, setThinking] = React.useState(false);
      const gameRef = React.useRef(game);
      const timerRef = React.useRef(null);
      gameRef.current = game;

      const publish = React.useCallback((next) => {
        store.game = next;
        gameRef.current = next;
        saveRecord(next.record);
        setGame(next);
      }, []);

      const setOpenState = React.useCallback((next) => {
        store.open = next;
        setOpen(next);
      }, []);

      // The assistant answers whenever it is its turn.
      React.useEffect(() => {
        if (!open || game.status !== 'playing' || game.turn !== WHITE) return undefined;
        setThinking(true);
        let cancelled = false;
        const delay = 260 + Math.random() * 240;
        timerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          const current = gameRef.current;
          if (current.status !== 'playing' || current.turn !== WHITE) {
            setThinking(false);
            return;
          }
          const move = chooseMove(current.board, WHITE, current.level);
          if (move === null) {
            setThinking(false);
            return;
          }
          publish(playStone(current, move.row, move.col, WHITE));
          setThinking(false);
        }, delay);
        return () => {
          cancelled = true;
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = null;
          setThinking(false);
        };
      }, [open, game, publish]);

      const onPlay = React.useCallback((row, col) => {
        const current = gameRef.current;
        if (current.status !== 'playing' || current.turn !== BLACK) return;
        const next = playStone(current, row, col, BLACK);
        if (next === current) return;
        publish(next);
      }, [publish]);

      const restart = () => {
        publish(freshGame(gameRef.current.level, gameRef.current.record));
        setThinking(false);
      };

      const setLevel = (level) => {
        publish({ ...freshGame(level, gameRef.current.record) });
      };

      const undo = () => publish(undoPair(gameRef.current));

      const face = t(stoneFace(game));
      const record = t('record', {
        win: game.record.win,
        loss: game.record.loss,
        draw: game.record.draw,
      });

      if (!open) {
        return h('div', {
          className: 'gomoku-root',
          style: { position: 'fixed', left: 16, bottom: 16, pointerEvents: 'auto' },
          children: h('button', {
            type: 'button',
            className: 'gomoku-launcher',
            title: t('open'),
            'aria-label': t('open'),
            onClick: () => setOpenState(true),
            children: [
              h('span', { key: 'g', className: 'gomoku-launcher-glyph', 'aria-hidden': 'true' }),
              h('span', { key: 'l', className: 'gomoku-launcher-label', children: t('open') }),
            ],
          }),
        });
      }

      return h('div', {
        className: 'gomoku-root gomoku-panel',
        style: { position: 'fixed', left: 16, bottom: 16, pointerEvents: 'auto' },
        children: [
          h('div', { key: 'head', className: 'gomoku-head', children: [
            h('span', { key: 'title', className: 'gomoku-title', children: t('title') }),
            h('div', { key: 'actions', className: 'gomoku-head-actions', children: [
              h('button', {
                key: 'undo',
                type: 'button',
                className: 'gomoku-icon-button',
                title: t('undo'),
                'aria-label': t('undo'),
                disabled: game.status !== 'playing' || game.turn !== BLACK || game.moves === 0,
                onClick: undo,
                children: h('span', { 'aria-hidden': 'true', children: '↺' }),
              }),
              h('button', {
                key: 'restart',
                type: 'button',
                className: 'gomoku-icon-button',
                title: t('restart'),
                'aria-label': t('restart'),
                onClick: restart,
                children: h('span', { 'aria-hidden': 'true', children: '⟳' }),
              }),
              h('button', {
                key: 'close',
                type: 'button',
                className: 'gomoku-icon-button',
                title: t('close'),
                'aria-label': t('close'),
                onClick: () => setOpenState(false),
                children: h('span', { 'aria-hidden': 'true', children: '×' }),
              }),
            ] }),
          ] }),
          h('div', { key: 'status', className: 'gomoku-status', 'aria-live': 'polite', children: [
            h('span', {
              key: 'dot',
              className: `gomoku-turn-dot${game.status === 'playing' ? (game.turn === BLACK ? ' black' : ' white') : ''}`,
              'aria-hidden': 'true',
            }),
            h('span', { key: 'face', className: 'gomoku-face', children: face }),
            h('span', { key: 'record', className: 'gomoku-record', children: record }),
          ] }),
          h('div', { key: 'board', className: 'gomoku-board-slot', children: h(Board, { game, onPlay, label: t('board.label') }) }),
          h('div', { key: 'levels', className: 'gomoku-levels', children: [
            h('span', { key: 'label', className: 'gomoku-levels-label', children: t('level') }),
            ...['easy', 'normal', 'hard'].map((level) => h('button', {
              key: level,
              type: 'button',
              className: 'gomoku-level',
              'data-active': game.level === level ? 'true' : undefined,
              'aria-pressed': game.level === level,
              onClick: () => setLevel(level),
              children: t(LEVELS[level].label),
            })),
          ] }),
          h('p', { key: 'hint', className: 'gomoku-hint', children: thinking ? t('hint.thinking') : t('hint') }),
        ],
      });
    }

    /* ------------------------------------------------------------------ *
     * Styles: theme tokens for surfaces and text, artwork colors for the board.
     * ------------------------------------------------------------------ */

    const STYLES = `
      .gomoku-root { z-index: 2; font-family: inherit; color: var(--dsw-alias-label-primary); }
      .gomoku-panel {
        width: 340px; box-sizing: border-box; padding: 12px;
        display: flex; flex-direction: column; gap: 10px;
        background: var(--dsw-alias-bg-overlay);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 14px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
      }
      .gomoku-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .gomoku-title { font-size: 13px; font-weight: 600; letter-spacing: 0.01em; }
      .gomoku-head-actions { display: flex; align-items: center; gap: 2px; }
      .gomoku-icon-button {
        width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center;
        padding: 0; border: none; border-radius: 7px; cursor: pointer;
        background: transparent; color: var(--dsw-alias-label-secondary); font-size: 15px; line-height: 1;
      }
      .gomoku-icon-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .gomoku-icon-button:disabled { opacity: 0.35; cursor: default; }
      .gomoku-icon-button:focus-visible, .gomoku-launcher:focus-visible, .gomoku-level:focus-visible, .gomoku-cell:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px;
      }
      .gomoku-status { display: flex; align-items: center; gap: 7px; font-size: 12px; min-width: 0; }
      .gomoku-turn-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; box-sizing: border-box; }
      .gomoku-turn-dot.black { background: #23262e; }
      .gomoku-turn-dot.white { background: #f7f5ef; border: 1px solid #b9b2a4; }
      .gomoku-face { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .gomoku-record { margin-left: auto; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .gomoku-board-wrap { display: block; }
      .gomoku-board-slot { display: block; width: 100%; }
      .gomoku-board-wrap {
        position: relative; width: 100%; aspect-ratio: 1 / 1; border-radius: 8px;
        background: #e8bd7e; box-sizing: border-box;
      }
      .gomoku-board {
        position: absolute; inset: 1px; box-sizing: border-box;
        background: #e8bd7e; border-radius: 7px;
        overflow: hidden; touch-action: manipulation;
      }
      .gomoku-lines { position: absolute; inset: 0; pointer-events: none; }
      .gomoku-line { position: absolute; background: #6f4a1e; opacity: 0.5; }
      .gomoku-line.v { width: 1px; }
      .gomoku-line.h { height: 1px; }
      .gomoku-star {
        position: absolute; transform: translate(-50%, -50%); border-radius: 50%;
        background: #6f4a1e; opacity: 0.75; pointer-events: none;
      }
      .gomoku-cells {
        position: absolute; display: grid;
      }
      .gomoku-cell {
        position: relative; padding: 0; margin: 0; border: none; background: transparent;
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        min-width: 0; min-height: 0; -webkit-tap-highlight-color: transparent;
      }
      .gomoku-cell:disabled { cursor: default; }
      .gomoku-cell:not(:disabled):hover::before {
        content: ''; position: absolute; left: 50%; top: 50%; width: 72%; height: 72%;
        transform: translate(-50%, -50%); border-radius: 50%;
        background: rgba(35, 38, 46, 0.18);
      }
      .gomoku-cell[data-last="true"]::after {
        content: ''; position: absolute; inset: 3%; border-radius: 3px;
        box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.9);
        pointer-events: none;
      }
      .gomoku-stone {
        position: relative; z-index: 1; display: block; box-sizing: border-box;
        border-radius: 50%; flex: none; pointer-events: none;
      }
      .gomoku-stone-black {
        background: radial-gradient(circle at 34% 30%, #5b6273, #23262e 62%);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
      }
      .gomoku-stone-white {
        background: radial-gradient(circle at 34% 30%, #ffffff, #f0ece1 64%);
        border: 1px solid rgba(122, 82, 34, 0.45);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
      }
      .gomoku-levels { display: flex; align-items: center; gap: 4px; font-size: 12px; }
      .gomoku-levels-label { color: var(--dsw-alias-label-secondary); margin-right: 2px; }
      .gomoku-level {
        border: 1px solid var(--dsw-alias-border-l1); background: transparent; cursor: pointer;
        color: var(--dsw-alias-label-secondary); border-radius: 7px; padding: 2px 8px; font: inherit; font-size: 11.5px;
      }
      .gomoku-level[data-active="true"] {
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        border-color: var(--dsw-alias-border-l2); font-weight: 600;
      }
      .gomoku-hint { margin: 0; font-size: 11px; line-height: 1.4; color: var(--dsw-alias-label-secondary); }
      .gomoku-launcher {
        display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px 0 9px;
        border-radius: 999px; cursor: pointer; font: inherit; font-size: 12px;
        color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-overlay);
        border: 1px solid var(--dsw-alias-border-l1);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
      }
      .gomoku-launcher:hover { background: var(--dsw-alias-bg-layer-2); }
      .gomoku-launcher-glyph {
        width: 16px; height: 16px; border-radius: 4px; background: #e8bd7e; position: relative; flex: none;
        background-image:
          linear-gradient(#7a5222, #7a5222), linear-gradient(#7a5222, #7a5222),
          linear-gradient(#7a5222, #7a5222), linear-gradient(#7a5222, #7a5222);
        background-size: 1px 100%, 1px 100%, 100% 1px, 100% 1px;
        background-position: 33% 0, 66% 0, 0 33%, 0 66%;
        background-repeat: no-repeat;
      }
      @media (max-width: 720px) {
        .gomoku-panel { width: min(340px, calc(100vw - 32px)); }
        .gomoku-launcher-label { display: none; }
        .gomoku-launcher { padding: 0; width: 34px; justify-content: center; }
      }
    `;

    /** Keep the win/loss record across page reloads and DSH restarts. */
    const RECORD_KEY = 'gomoku.record.v1';

    function loadRecord() {
      const empty = { win: 0, loss: 0, draw: 0 };
      try {
        const raw = globalThis.localStorage?.getItem(RECORD_KEY);
        if (raw === null || raw === undefined) return empty;
        const parsed = JSON.parse(raw);
        const number = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
        return { win: number(parsed?.win), loss: number(parsed?.loss), draw: number(parsed?.draw) };
      } catch {
        return empty;
      }
    }

    function saveRecord(record) {
      try {
        globalThis.localStorage?.setItem(RECORD_KEY, JSON.stringify(record));
      } catch {
        /* storage unavailable (private window, quota): the in-memory record still works */
      }
    }

    /** Session-lived game memory: survives collapsing and reopening the board. */
    const store = { game: freshGame('normal', loadRecord()), open: false };

    const zh = {
      'title': '五子棋小憩',
      'board.label': '五子棋棋盘',
      'open': '来一局五子棋',
      'close': '收起棋盘',
      'restart': '重新开始',
      'undo': '悔棋',
      'level': '难度',
      'level.easy': '轻松',
      'level.normal': '普通',
      'level.hard': '认真',
      'record': '胜 {win} · 负 {loss} · 和 {draw}',
      'hint': '你执黑先行，连成五子即胜。',
      'hint.thinking': '对方正在落子…',
      'face.start': '你先来，落子吧',
      'face.yourTurn': '轮到你了',
      'face.thinking': '对方思考中…',
      'face.win': '你赢了，漂亮的一手',
      'face.loss': '对方连成五子，再来一局？',
      'face.draw': '棋盘满了，平局',
    };

    const en = {
      'title': 'Gomoku break',
      'board.label': 'Gomoku board',
      'open': 'Play Gomoku',
      'close': 'Hide the board',
      'restart': 'Restart',
      'undo': 'Undo',
      'level': 'Level',
      'level.easy': 'Easy',
      'level.normal': 'Normal',
      'level.hard': 'Hard',
      'record': '{win}W · {loss}L · {draw}D',
      'hint': 'You play black and move first; five in a row wins.',
      'hint.thinking': 'Your opponent is thinking…',
      'face.start': 'Your move to start',
      'face.yourTurn': 'Your turn',
      'face.thinking': 'Thinking…',
      'face.win': 'You win — nice one',
      'face.loss': 'Your opponent got five. Again?',
      'face.draw': 'The board is full — a draw',
    };

    /** Locale namespace owned by this bundle. */
    const NS = 'gomoku';

    return {
      // `locale` is a hard dependency: without it the slot's `t` would fall back
      // to English, which is exactly what happens when it is fetched opportunistically.
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'gomoku: dictionaries');
        ctx.slots.inject('shell.overlay', () => {
          const style = ctx.effect(() => {
            if (typeof document === 'undefined') return () => {};
            const element = document.createElement('style');
            element.setAttribute('data-plugin', 'dsh-gomoku');
            element.textContent = STYLES;
            document.head.appendChild(element);
            return () => {
              element.remove();
            };
          }, 'gomoku: styles');
          const entry = ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'gomoku',
              order: 30,
              locale: NS,
            },
            GamePanel,
          );
          return () => {
            entry();
            style();
          };
        });
      },
    };
  },
});
