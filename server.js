const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, "public")));

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

function createInitialBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const backRank = ["r", "n", "b", "q", "k", "b", "n", "r"];
  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: "b", type: backRank[c], moved: false };
    board[1][c] = { color: "b", type: "p", moved: false };
    board[6][c] = { color: "w", type: "p", moved: false };
    board[7][c] = { color: "w", type: backRank[c], moved: false };
  }
  return board;
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function findKing(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === "k") return { r, c };
    }
  }
  return null;
}

function isSquareAttacked(board, targetR, targetC, byColor) {
  const pawnDir = byColor === "w" ? -1 : 1;
  for (const dc of [-1, 1]) {
    const pr = targetR - pawnDir;
    const pc = targetC + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.color === byColor && p.type === "p") return true;
    }
  }
  const knightMoves = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightMoves) {
    const r = targetR + dr, c = targetC + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.color === byColor && p.type === "n") return true;
    }
  }
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const r = targetR + dr, c = targetC + dc;
      if (inBounds(r, c)) {
        const p = board[r][c];
        if (p && p.color === byColor && p.type === "k") return true;
      }
    }
  }
  const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diagDirs) {
    let r = targetR + dr, c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === "b" || p.type === "q")) return true;
        break;
      }
      r += dr; c += dc;
    }
  }
  const orthoDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of orthoDirs) {
    let r = targetR + dr, c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === "r" || p.type === "q")) return true;
        break;
      }
      r += dr; c += dc;
    }
  }
  return false;
}

function getPseudoMoves(board, r, c, enPassant) {
  const piece = board[r][c];
  if (!piece) return [];
  const moves = [];
  const color = piece.color;
  const enemy = color === "w" ? "b" : "w";

  if (piece.type === "p") {
    const dir = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    if (inBounds(r + dir, c) && !board[r + dir][c]) {
      moves.push({ toR: r + dir, toC: c });
      if (r === startRow && !board[r + dir * 2][c]) {
        moves.push({ toR: r + dir * 2, toC: c, doublePawn: true });
      }
    }
    for (const dc of [-1, 1]) {
      const nr = r + dir, nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (target && target.color === enemy) {
        moves.push({ toR: nr, toC: nc, capture: true });
      } else if (enPassant && enPassant.r === nr && enPassant.c === nc) {
        moves.push({ toR: nr, toC: nc, enPassant: true, capture: true });
      }
    }
  }

  if (piece.type === "n") {
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) {
      const nr = r + dr, nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const t = board[nr][nc];
      if (!t || t.color === enemy) moves.push({ toR: nr, toC: nc, capture: !!t });
    }
  }

  const slide = (dirs) => {
    for (const [dr, dc] of dirs) {
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc)) {
        const t = board[nr][nc];
        if (!t) {
          moves.push({ toR: nr, toC: nc });
        } else {
          if (t.color === enemy) moves.push({ toR: nr, toC: nc, capture: true });
          break;
        }
        nr += dr; nc += dc;
      }
    }
  };

  if (piece.type === "b") slide([[-1, -1], [-1, 1], [1, -1], [1, 1]]);
  if (piece.type === "r") slide([[-1, 0], [1, 0], [0, -1], [0, 1]]);
  if (piece.type === "q") slide([
    [-1, -1], [-1, 1], [1, -1], [1, 1],
    [-1, 0], [1, 0], [0, -1], [0, 1],
  ]);

  if (piece.type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr, nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const t = board[nr][nc];
        if (!t || t.color === enemy) moves.push({ toR: nr, toC: nc, capture: !!t });
      }
    }
    if (!piece.moved && !isSquareAttacked(board, r, c, enemy)) {
      const rookK = board[r][7];
      if (rookK && rookK.color === color && rookK.type === "r" && !rookK.moved) {
        if (!board[r][5] && !board[r][6] &&
            !isSquareAttacked(board, r, 5, enemy) &&
            !isSquareAttacked(board, r, 6, enemy)) {
          moves.push({ toR: r, toC: 6, castle: "K" });
        }
      }
      const rookQ = board[r][0];
      if (rookQ && rookQ.color === color && rookQ.type === "r" && !rookQ.moved) {
        if (!board[r][1] && !board[r][2] && !board[r][3] &&
            !isSquareAttacked(board, r, 2, enemy) &&
            !isSquareAttacked(board, r, 3, enemy)) {
          moves.push({ toR: r, toC: 2, castle: "Q" });
        }
      }
    }
  }

  return moves;
}

function applyMoveToBoard(board, fromR, fromC, move, promotion = "q") {
  const next = cloneBoard(board);
  const piece = next[fromR][fromC];
  next[fromR][fromC] = null;

  if (move.enPassant) {
    const capRow = piece.color === "w" ? move.toR + 1 : move.toR - 1;
    next[capRow][move.toC] = null;
  }

  const placed = { ...piece, moved: true };
  if (piece.type === "p" && (move.toR === 0 || move.toR === 7)) {
    placed.type = ["q", "r", "b", "n"].includes(promotion) ? promotion : "q";
  }
  next[move.toR][move.toC] = placed;

  if (move.castle === "K") {
    const rook = next[fromR][7];
    next[fromR][7] = null;
    next[fromR][5] = { ...rook, moved: true };
  } else if (move.castle === "Q") {
    const rook = next[fromR][0];
    next[fromR][0] = null;
    next[fromR][3] = { ...rook, moved: true };
  }
  return next;
}

function getLegalMoves(game, r, c) {
  const piece = game.board[r][c];
  if (!piece) return [];
  const enemy = piece.color === "w" ? "b" : "w";
  return getPseudoMoves(game.board, r, c, game.enPassant).filter((m) => {
    const sim = applyMoveToBoard(game.board, r, c, m, "q");
    const king = findKing(sim, piece.color);
    if (!king) return false;
    return !isSquareAttacked(sim, king.r, king.c, enemy);
  });
}

function hasAnyLegalMove(game, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = game.board[r][c];
      if (p && p.color === color && getLegalMoves(game, r, c).length > 0) {
        return true;
      }
    }
  }
  return false;
}

const game = {
  status: "waiting",
  turn: "w",
  board: createInitialBoard(),
  enPassant: null,
  lastMove: null,
  history: [],
  winner: null,
  reason: null,
  players: { w: null, b: null },
  hostSocketId: null,
};

function publicState() {
  const kingW = findKing(game.board, "w");
  const kingB = findKing(game.board, "b");
  const inCheckW = kingW ? isSquareAttacked(game.board, kingW.r, kingW.c, "b") : false;
  const inCheckB = kingB ? isSquareAttacked(game.board, kingB.r, kingB.c, "w") : false;

  return {
    status: game.status,
    turn: game.turn,
    board: game.board,
    lastMove: game.lastMove,
    history: game.history,
    winner: game.winner,
    reason: game.reason,
    inCheck: { w: inCheckW, b: inCheckB },
    hostSocketId: game.hostSocketId,
    players: {
      w: game.players.w ? { name: game.players.w.name, connected: true } : null,
      b: game.players.b ? { name: game.players.b.name, connected: true } : null,
    },
  };
}

function resetMatch(keepStatusWaiting = false) {
  game.board = createInitialBoard();
  game.turn = "w";
  game.enPassant = null;
  game.lastMove = null;
  game.history = [];
  game.winner = null;
  game.reason = null;
  game.status = keepStatusWaiting ? "waiting" : "playing";
}

io.on("connection", (socket) => {
  socket.on("join_game", ({ name } = {}) => {
    const cleanName = String(name || "").trim().slice(0, 20);
    let assignedColor = null;

    if (!game.players.w) {
      game.players.w = { socketId: socket.id, name: cleanName || "1-O‘yinchi (Oq)" };
      assignedColor = "w";
      if (!game.hostSocketId) game.hostSocketId = socket.id;
    } else if (!game.players.b) {
      game.players.b = { socketId: socket.id, name: cleanName || "2-O‘yinchi (Qora)" };
      assignedColor = "b";
    } else {
      assignedColor = "spectator";
    }

    socket.emit("assigned", { color: assignedColor, socketId: socket.id });
    io.emit("game_state", publicState());
  });

  socket.on("start_game", () => {
    if (socket.id !== game.hostSocketId) return;
    if (!game.players.w || !game.players.b) return;
    resetMatch(false);
    io.emit("game_state", publicState());
  });

  socket.on("restart_game", () => {
    if (socket.id !== game.hostSocketId) return;
    resetMatch(false);
    io.emit("game_state", publicState());
  });

  socket.on("request_legal_moves", ({ r, c }) => {
    if (game.status !== "playing") return;
    const isWhite = game.players.w?.socketId === socket.id;
    const isBlack = game.players.b?.socketId === socket.id;
    const playerColor = isWhite ? "w" : isBlack ? "b" : null;
    if (!playerColor || playerColor !== game.turn) return;
    const piece = game.board[r]?.[c];
    if (!piece || piece.color !== playerColor) return;
    socket.emit("legal_moves", { r, c, moves: getLegalMoves(game, r, c) });
  });

  socket.on("make_move", ({ fromR, fromC, toR, toC, promotion }) => {
    if (game.status !== "playing") return;
    const isWhite = game.players.w?.socketId === socket.id;
    const isBlack = game.players.b?.socketId === socket.id;
    const playerColor = isWhite ? "w" : isBlack ? "b" : null;
    if (!playerColor || playerColor !== game.turn) return;

    const piece = game.board[fromR]?.[fromC];
    if (!piece || piece.color !== playerColor) return;

    const legal = getLegalMoves(game, fromR, fromC);
    const chosen = legal.find((m) => m.toR === toR && m.toC === toC);
    if (!chosen) return;

    game.board = applyMoveToBoard(game.board, fromR, fromC, chosen, promotion);
    game.enPassant = chosen.doublePawn
      ? { r: (fromR + toR) / 2, c: fromC }
      : null;

    const notation =
      chosen.castle === "K"
        ? "O-O"
        : chosen.castle === "Q"
          ? "O-O-O"
          : `${FILES[fromC]}${8 - fromR}${chosen.capture ? "x" : "-"}${FILES[toC]}${8 - toR}`;

    game.lastMove = { fromR, fromC, toR, toC };
    game.history.push({ color: playerColor, notation });

    const nextTurn = playerColor === "w" ? "b" : "w";
    game.turn = nextTurn;

    const kingNext = findKing(game.board, nextTurn);
    const enemyOfNext = nextTurn === "w" ? "b" : "w";
    const inCheck = kingNext ? isSquareAttacked(game.board, kingNext.r, kingNext.c, enemyOfNext) : false;
    const canMove = hasAnyLegalMove(game, nextTurn);

    if (!canMove) {
      game.status = "finished";
      if (inCheck) {
        game.winner = playerColor;
        game.reason = "Mat (Checkmate)";
      } else {
        game.winner = "draw";
        game.reason = "Pat (Stalemate)";
      }
    }

    io.emit("game_state", publicState());
  });

  socket.on("disconnect", () => {
    if (game.players.w?.socketId === socket.id) game.players.w = null;
    if (game.players.b?.socketId === socket.id) game.players.b = null;

    if (game.hostSocketId === socket.id) {
      game.hostSocketId = game.players.w?.socketId || game.players.b?.socketId || null;
    }

    if (game.status === "playing" && (!game.players.w || !game.players.b)) {
      game.status = "waiting";
    }
    io.emit("game_state", publicState());
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Chess server running on http://0.0.0.0:${PORT}`);
});
