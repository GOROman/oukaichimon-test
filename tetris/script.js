// Tetris implementation in vanilla JS
// Board constants
const BOARD_COLS = 10;
const BOARD_ROWS = 20;
const TILE_SIZE = 32; // pixels

// Gravity timings per level (ms per row)
const LEVEL_SPEED_MS = [
  800, 720, 630, 550, 470, 380, 300, 220, 130, 100,
  90, 80, 70, 60, 50, 45, 40, 35, 30, 25
];

// Tetromino definitions in spawn orientation (SRS-like offsets handled by rotation)
const TETROMINOES = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ],
  O: [
    [1, 1],
    [1, 1]
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0]
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0]
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0]
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0]
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0]
  ]
};

const COLORS = {
  I: '#33d1ff',
  O: '#ffd633',
  T: '#c266ff',
  S: '#33ff99',
  Z: '#ff6680',
  J: '#6699ff',
  L: '#ff9f40'
};

const PIECE_TYPES = Object.keys(TETROMINOES);

class RandomBag {
  constructor() {
    this.bag = [];
  }
  draw() {
    if (this.bag.length === 0) {
      this.bag = PIECE_TYPES.slice();
      // shuffle
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop();
  }
}

function rotateMatrix(matrix) {
  const h = matrix.length;
  const w = matrix[0].length;
  const res = Array.from({ length: w }, () => Array(h).fill(0));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      res[x][h - 1 - y] = matrix[y][x];
    }
  }
  return res;
}

function clone2D(arr) {
  return arr.map(row => row.slice());
}

class Piece {
  constructor(type) {
    this.type = type;
    this.matrix = clone2D(TETROMINOES[type]);
    this.x = Math.floor((BOARD_COLS - this.matrix[0].length) / 2);
    this.y = -this.spawnHeight();
    this.lockDelayMs = 0;
    this.hasSwapped = false;
  }
  spawnHeight() {
    // let piece spawn above visible area depending on height
    return this.matrix.length;
  }
  rotateCW(board) {
    const rotated = rotateMatrix(this.matrix);
    if (this.canMoveTo(board, this.x, this.y, rotated)) {
      this.matrix = rotated;
      return true;
    }
    // simple wall kicks: try small offsets
    const kicks = [
      [1, 0], [-1, 0], [0, -1], [2, 0], [-2, 0]
    ];
    for (const [dx, dy] of kicks) {
      if (this.canMoveTo(board, this.x + dx, this.y + dy, rotated)) {
        this.x += dx; this.y += dy; this.matrix = rotated; return true;
      }
    }
    return false;
  }
  rotateCCW(board) {
    // three CW rotations is CCW
    return this.rotateCW(board) && this.rotateCW(board) && this.rotateCW(board);
  }
  canMoveTo(board, x, y, mat = this.matrix) {
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const nx = x + c;
        const ny = y + r;
        if (nx < 0 || nx >= BOARD_COLS || ny >= BOARD_ROWS) return false;
        if (ny >= 0 && board[ny][nx]) return false;
      }
    }
    return true;
  }
}

class Game {
  constructor() {
    this.canvas = document.getElementById('board');
    this.ctx = this.canvas.getContext('2d');
    this.holdCanvas = document.getElementById('hold');
    this.holdCtx = this.holdCanvas.getContext('2d');
    this.nextCanvases = Array.from(document.querySelectorAll('#next-list .next'));
    this.nextCtxs = this.nextCanvases.map(c => c.getContext('2d'));

    this.scoreEl = document.getElementById('score');
    this.linesEl = document.getElementById('lines');
    this.levelEl = document.getElementById('level');

    this.btnStart = document.getElementById('btn-start');
    this.btnPause = document.getElementById('btn-pause');
    this.btnRestart = document.getElementById('btn-restart');
    this.btnResume = document.getElementById('btn-resume');
    this.overlay = document.getElementById('overlay');
    this.overlayText = document.getElementById('overlay-text');

    this.reset();
    this.addEvents();
    this.render();
    this.drawSidePanels();
  }

  reset() {
    this.board = Array.from({ length: BOARD_ROWS }, () => Array(BOARD_COLS).fill(null));
    this.random = new RandomBag();
    this.current = new Piece(this.random.draw());
    this.queue = [this.random.draw(), this.random.draw(), this.random.draw(), this.random.draw(), this.random.draw()];
    this.holdType = null;
    this.canHold = true;
    this.isPaused = false;
    this.isOver = false;
    this.dropAccumulator = 0;
    this.lastTime = 0;
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.updateStats();
  }

  addEvents() {
    document.addEventListener('keydown', (e) => {
      if (this.isOver) return;
      if (e.key === 'p' || e.key === 'P') { this.togglePause(); return; }
      if (this.isPaused) return;
      switch (e.key) {
        case 'ArrowLeft':
          this.move(-1); break;
        case 'ArrowRight':
          this.move(1); break;
        case 'ArrowDown':
          this.softDrop(); break;
        case 'ArrowUp':
        case 'x': case 'X':
          this.rotateCW(); break;
        case 'z': case 'Z':
          this.rotateCCW(); break;
        case ' ': // Space
          e.preventDefault();
          this.hardDrop(); break;
        case 'c': case 'C':
          this.hold(); break;
        case 'r': case 'R':
          this.restart(); break;
      }
    });

    this.btnStart.addEventListener('click', () => {
      if (this.isOver) this.reset();
      this.start();
    });
    this.btnPause.addEventListener('click', () => this.togglePause());
    this.btnRestart.addEventListener('click', () => this.restart());
    this.btnResume.addEventListener('click', () => this.togglePause());
  }

  start() {
    if (this.gameLoopId) cancelAnimationFrame(this.gameLoopId);
    this.isPaused = false;
    this.isOver = false;
    this.overlay.classList.add('hidden');
    this.lastTime = performance.now();
    const loop = (t) => {
      const dt = t - this.lastTime; this.lastTime = t;
      this.update(dt);
      this.render();
      this.gameLoopId = requestAnimationFrame(loop);
    };
    this.gameLoopId = requestAnimationFrame(loop);
  }

  restart() {
    this.reset();
    this.start();
  }

  togglePause() {
    if (this.isOver) return;
    this.isPaused = !this.isPaused;
    if (this.isPaused) {
      this.overlayText.textContent = 'Paused';
      this.overlay.classList.remove('hidden');
    } else {
      this.overlay.classList.add('hidden');
      this.lastTime = performance.now();
    }
  }

  update(dt) {
    if (this.isPaused) return;
    const speed = LEVEL_SPEED_MS[Math.min(this.level - 1, LEVEL_SPEED_MS.length - 1)];
    this.dropAccumulator += dt;
    while (this.dropAccumulator >= speed) {
      this.dropAccumulator -= speed;
      this.stepDown();
    }
  }

  move(dir) {
    const nx = this.current.x + dir;
    if (this.current.canMoveTo(this.board, nx, this.current.y)) {
      this.current.x = nx;
      this.render();
    }
  }

  rotateCW() {
    if (this.current.rotateCW(this.board)) this.render();
  }

  rotateCCW() {
    if (this.current.rotateCCW(this.board)) this.render();
  }

  softDrop() {
    if (this.current.canMoveTo(this.board, this.current.x, this.current.y + 1)) {
      this.current.y += 1;
      this.score += 1; // soft drop point
      this.updateStats();
      this.render();
    } else {
      this.lockPiece();
    }
  }

  hardDrop() {
    let dropDistance = 0;
    while (this.current.canMoveTo(this.board, this.current.x, this.current.y + 1)) {
      this.current.y += 1;
      dropDistance++;
    }
    this.score += dropDistance * 2; // hard drop points
    this.lockPiece();
  }

  stepDown() {
    if (this.current.canMoveTo(this.board, this.current.x, this.current.y + 1)) {
      this.current.y += 1;
    } else {
      this.lockPiece();
    }
  }

  hold() {
    if (!this.canHold) return;
    const prevHold = this.holdType;
    this.holdType = this.current.type;
    if (prevHold) {
      this.current = new Piece(prevHold);
    } else {
      this.spawnNext();
    }
    this.canHold = false;
    this.drawSidePanels();
    this.render();
  }

  spawnNext() {
    const nextType = this.queue.shift();
    this.queue.push(this.random.draw());
    this.current = new Piece(nextType);
    this.canHold = true;
    // game over if spawn collides
    if (!this.current.canMoveTo(this.board, this.current.x, this.current.y)) {
      this.gameOver();
    }
    this.drawSidePanels();
  }

  lockPiece() {
    const { matrix, x, y, type } = this.current;
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (!matrix[r][c]) continue;
        const by = y + r;
        const bx = x + c;
        if (by >= 0 && by < BOARD_ROWS && bx >= 0 && bx < BOARD_COLS) {
          this.board[by][bx] = type;
        } else if (by < 0) {
          // overlapped above board -> game over
          this.gameOver();
          return;
        }
      }
    }
    const cleared = this.clearLines();
    if (cleared > 0) {
      const points = [0, 100, 300, 500, 800];
      this.score += points[cleared] * this.level;
      this.lines += cleared;
      this.level = 1 + Math.floor(this.lines / 10);
      this.updateStats();
    }
    this.spawnNext();
  }

  clearLines() {
    let cleared = 0;
    for (let r = BOARD_ROWS - 1; r >= 0; r--) {
      if (this.board[r].every(cell => cell)) {
        this.board.splice(r, 1);
        this.board.unshift(Array(BOARD_COLS).fill(null));
        cleared++;
        r++; // recheck same row index after shift
      }
    }
    return cleared;
  }

  updateStats() {
    this.scoreEl.textContent = String(this.score);
    this.linesEl.textContent = String(this.lines);
    this.levelEl.textContent = String(this.level);
  }

  gameOver() {
    this.isOver = true;
    this.overlayText.textContent = 'Game Over';
    this.overlay.classList.remove('hidden');
    if (this.gameLoopId) cancelAnimationFrame(this.gameLoopId);
  }

  render() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // draw grid background
    this.drawGrid();
    // draw placed tiles
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const type = this.board[r][c];
        if (type) this.drawTile(c, r, COLORS[type]);
      }
    }
    // draw ghost
    const ghostY = this.computeGhostY();
    this.drawPiece(this.current, ghostY, true);
    // draw current piece
    this.drawPiece(this.current, this.current.y, false);
  }

  drawGrid() {
    const { ctx } = this;
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const x = c * TILE_SIZE;
        const y = r * TILE_SIZE;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#0f1430' : '#0d122b';
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.strokeRect(x, y, TILE_SIZE, TILE_SIZE);
      }
    }
  }

  drawTile(c, r, color, alpha = 1) {
    const x = c * TILE_SIZE;
    const y = r * TILE_SIZE;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    // base
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    // gloss
    const grad = ctx.createLinearGradient(x, y, x, y + TILE_SIZE);
    grad.addColorStop(0, 'rgba(255,255,255,0.25)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.05)');
    grad.addColorStop(0.41, 'rgba(0,0,0,0.1)');
    grad.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = grad;
    ctx.fillRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    // outline
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
    ctx.restore();
  }

  drawPiece(piece, yOverride, isGhost) {
    const mat = piece.matrix;
    const color = COLORS[piece.type];
    const alpha = isGhost ? 0.25 : 1;
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const x = piece.x + c;
        const y = (yOverride !== undefined ? yOverride : piece.y) + r;
        if (y < 0) continue; // skip above board
        this.drawTile(x, y, color, alpha);
      }
    }
  }

  computeGhostY() {
    let gy = this.current.y;
    while (this.current.canMoveTo(this.board, this.current.x, gy + 1)) {
      gy++;
    }
    return gy;
  }

  drawSidePanels() {
    // Hold
    this.holdCtx.clearRect(0, 0, this.holdCanvas.width, this.holdCanvas.height);
    if (this.holdType) {
      this.drawMini(this.holdCtx, this.holdCanvas, this.holdType);
    }
    // Next
    this.nextCtxs.forEach((ctx, i) => {
      const canvas = this.nextCanvases[i];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const type = this.queue[i];
      if (type) this.drawMini(ctx, canvas, type);
    });
  }

  drawMini(ctx, canvas, type) {
    const mat = TETROMINOES[type];
    const size = 24;
    // center matrix inside canvas
    const w = mat[0].length * size;
    const h = mat.length * size;
    const offsetX = Math.floor((canvas.width - w) / 2);
    const offsetY = Math.floor((canvas.height - h) / 2);
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const x = offsetX + c * size;
        const y = offsetY + r * size;
        ctx.fillStyle = COLORS[type];
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      }
    }
  }
}

// Initialize
window.addEventListener('load', () => {
  const game = new Game();
});

