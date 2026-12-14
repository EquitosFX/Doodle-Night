/* Doodle Night: code shared by the TV screen and the phone controller. */
(function (global) {
  'use strict';

  // Logical drawing size. Phones and the TV both draw in these units, then scale to their screens.
  var CANVAS_W = 800, CANVAS_H = 1000;

  var PLAYER_COLOURS = [
    '#ff5d73', '#ff9f1c', '#ffd23f', '#7bd94f', '#2ec4b6', '#3fa7ff',
    '#6c63ff', '#b46cff', '#ff6fd8', '#a0673c', '#8d99ae', '#ff7a45',
    '#00cec9', '#fdcb6e', '#e84393', '#4b4b6b'
  ];

  var INK_COLOURS = [
    '#1d1d1f', '#e63946', '#ff8a00', '#ffd60a', '#2bb24c',
    '#38b6ff', '#2f4fd8', '#8e44ad', '#ff6fae', '#8b5a2b'
  ];
  // Second palette row: light/dark shades and skin tones.
  var INK_EXTRA = [
    '#ffffff', '#c7c7cc', '#6e6e73', '#f7d1b5', '#c68642',
    '#ffb3c1', '#a8e6a3', '#1b6b3a', '#1a2b6b', '#c9b6ff'
  ];
  var ERASER = '#ffffff';
  var REACTIONS = ['\u2764\ufe0f', '\ud83d\ude02', '\ud83d\ude2e', '\ud83e\udd14', '\ud83d\udc4f', '\ud83d\udd25'];
  var BRUSH_SIZES = [7, 16, 34];
  var FACE_COUNT = 12;
  var HAT_NAMES = ['No hat', 'Cap', 'Beanie', 'Party hat', 'Top hat', 'Bow', 'Headphones', 'Flower', 'Horns', 'Halo', 'Cowboy hat', 'Wizard hat', 'Antenna'];
  var EXTRA_NAMES = ['Nothing', 'Moustache', 'Glasses', 'Freckles', 'Beard', 'Eye patch', 'Plaster', 'Monocle', 'Bow tie'];
  var HAT_COUNT = HAT_NAMES.length, EXTRA_COUNT = EXTRA_NAMES.length;
  var EMOTES = ['\ud83d\udc4b', '\ud83d\ude02', '\ud83c\udf89', '\ud83d\ude0e', '\ud83d\ude48', '\ud83d\udc83'];

  function hatSVG(hat) {
    var k = '#22223b', sw = ' stroke="' + k + '" stroke-width="3" stroke-linejoin="round"';
    switch (hat) {
      case 1: return '<path d="M20 26 Q50 -8 80 26 Z" fill="#e63946"' + sw + '/><path d="M62 24 Q88 20 98 28 Q80 32 62 30 Z" fill="#b71c2b"' + sw + '/><circle cx="50" cy="6" r="3" fill="' + k + '"/>';
      case 2: return '<path d="M17 28 Q50 -12 83 28 Z" fill="#2ec4b6"' + sw + '/><rect x="14" y="20" width="72" height="12" rx="6" fill="#1a9e92"' + sw + '/><circle cx="50" cy="-4" r="8" fill="#fff"' + sw + '/>';
      case 3: return '<path d="M32 22 L50 -26 L68 22 Z" fill="#ffd23f"' + sw + '/><path d="M38 6 L62 6 M43 -8 L57 -8" stroke="#ff5d8f" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="-28" r="6" fill="#ff5d8f"' + sw + '/>';
      case 4: return '<rect x="28" y="-24" width="44" height="40" rx="4" fill="#2d2d44"' + sw + '/><rect x="28" y="2" width="44" height="7" fill="#e63946"/><rect x="14" y="13" width="72" height="9" rx="4" fill="#2d2d44"' + sw + '/>';
      case 5: return '<g transform="translate(70 14) rotate(15)"><path d="M0 0 L-18 -11 L-18 11 Z M0 0 L18 -11 L18 11 Z" fill="#ff6fae"' + sw + '/><circle r="5" fill="#ff3d8b"' + sw + '/></g>';
      case 6: return '<path d="M12 50 Q10 -4 50 -4 Q90 -4 88 50" fill="none" stroke="' + k + '" stroke-width="7" stroke-linecap="round"/><rect x="2" y="38" width="16" height="26" rx="7" fill="#6c63ff"' + sw + '/><rect x="82" y="38" width="16" height="26" rx="7" fill="#6c63ff"' + sw + '/>';
      case 7: return '<g transform="translate(72 14)"><circle cx="0" cy="-9" r="7" fill="#ff8fab"' + sw + '/><circle cx="9" cy="-2" r="7" fill="#ff8fab"' + sw + '/><circle cx="5" cy="8" r="7" fill="#ff8fab"' + sw + '/><circle cx="-6" cy="8" r="7" fill="#ff8fab"' + sw + '/><circle cx="-9" cy="-2" r="7" fill="#ff8fab"' + sw + '/><circle r="6" fill="#ffd23f"' + sw + '/></g>';
      case 8: return '<path d="M26 20 Q14 2 22 -12 Q28 6 40 14 Z" fill="#e63946"' + sw + '/><path d="M74 20 Q86 2 78 -12 Q72 6 60 14 Z" fill="#e63946"' + sw + '/>';
      case 9: return '<ellipse cx="50" cy="-8" rx="26" ry="7" fill="none" stroke="#ffd23f" stroke-width="6"/><ellipse cx="50" cy="-8" rx="26" ry="7" fill="none" stroke="#fff6c2" stroke-width="2"/>';
      case 10: return '<path d="M30 18 Q30 -14 50 -8 Q70 -14 70 18 Z" fill="#a0673c"' + sw + '/><path d="M4 18 Q50 34 96 18 Q50 6 4 18 Z" fill="#8a5530"' + sw + '/><path d="M31 10 Q50 16 69 10" stroke="#5c3a1e" stroke-width="5" fill="none"/>';
      case 11: return '<path d="M26 20 L58 -30 L74 20 Z" fill="#6c3fd6"' + sw + '/><path d="M46 0 l3 6 6 1 -5 4 1 6 -5 -3 -5 3 1 -6 -5 -4 6 -1 z" fill="#ffd23f"/><ellipse cx="50" cy="20" rx="34" ry="7" fill="#5530b0"' + sw + '/>';
      case 12: return '<path d="M50 12 L50 -10" stroke="' + k + '" stroke-width="4"/><circle cx="50" cy="-14" r="7" fill="#ff5d73"' + sw + '/>';
    }
    return '';
  }

  function extraSVG(extra) {
    var k = '#22223b', sw = ' stroke="' + k + '" stroke-width="3" stroke-linejoin="round"';
    switch (extra) {
      case 1: return '<path d="M34 57 Q42 49 50 55 Q58 49 66 57 Q58 63 50 58 Q42 63 34 57 Z" fill="' + k + '"/>';
      case 2: return '<circle cx="38" cy="45" r="11" fill="rgba(255,255,255,.3)"' + sw + '/><circle cx="62" cy="45" r="11" fill="rgba(255,255,255,.3)"' + sw + '/><path d="M49 45 L51 45 M27 43 L18 40 M73 43 L82 40" stroke="' + k + '" stroke-width="3"/>';
      case 3: return '<g fill="#a0522d" opacity=".7"><circle cx="27" cy="56" r="2"/><circle cx="33" cy="60" r="2"/><circle cx="25" cy="62" r="2"/><circle cx="73" cy="56" r="2"/><circle cx="67" cy="60" r="2"/><circle cx="75" cy="62" r="2"/></g>';
      case 4: return '<path d="M18 58 Q20 94 50 94 Q80 94 82 58 Q70 78 50 74 Q30 78 18 58 Z" fill="#5c3a1e"' + sw + '/>';
      case 5: return '<path d="M16 34 L84 30" stroke="' + k + '" stroke-width="3"/><ellipse cx="62" cy="45" rx="11" ry="9" fill="' + k + '"/>';
      case 6: return '<g transform="translate(66 24) rotate(-25)"><rect x="-13" y="-5" width="26" height="10" rx="4" fill="#f7d1b5"' + sw + '/><rect x="-4" y="-5" width="8" height="10" fill="#e9b796"/></g>';
      case 7: return '<circle cx="62" cy="45" r="11" fill="rgba(255,255,255,.35)" stroke="#d4a017" stroke-width="3.5"/><path d="M72 50 Q80 66 74 80" stroke="#d4a017" stroke-width="2" fill="none"/>';
      case 8: return '<path d="M50 88 L34 80 L34 96 Z M50 88 L66 80 L66 96 Z" fill="#e63946"' + sw + '/><circle cx="50" cy="88" r="4.5" fill="#b71c2b"' + sw + '/>';
    }
    return '';
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, (n >> 16) + amt));
    var g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    var b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  // A round doodle character in the player's colour, with a face, an optional hat and an optional extra.
  var clipSeq = 0;
  var BLOB = 'M50 8 C78 8 92 26 92 52 C92 76 74 90 50 90 C26 90 8 76 8 52 C8 26 22 8 50 8 Z';
  // A valid photo is a small JPEG data URL made by the phone.
  function okPhoto(photo) { return typeof photo === 'string' && photo.indexOf('data:image/jpeg;base64,') === 0 && photo.length < 80000; }

  function avatarSVG(colour, face, size, hat, acc, photo) {
    if (okPhoto(photo)) {
      // Their own face inside the character's outline, with any hat and extra on top.
      var id = 'dnclip' + (++clipSeq);
      var dk = shade(colour || PLAYER_COLOURS[0], -70);
      return '<svg class="avatar photo" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" style="overflow:visible" xmlns="http://www.w3.org/2000/svg">' +
        '<defs><clipPath id="' + id + '"><path d="' + BLOB + '"/></clipPath></defs>' +
        '<ellipse cx="50" cy="93" rx="30" ry="5" fill="rgba(0,0,0,.18)"/>' +
        '<path d="' + BLOB + '" fill="' + (colour || PLAYER_COLOURS[0]) + '"/>' +
        '<image href="' + photo + '" x="8" y="8" width="84" height="84" preserveAspectRatio="xMidYMid slice" clip-path="url(#' + id + ')"/>' +
        '<path d="' + BLOB + '" fill="none" stroke="' + (colour || PLAYER_COLOURS[0]) + '" stroke-width="7"/>' +
        '<path d="' + BLOB + '" fill="none" stroke="' + dk + '" stroke-width="2.5"/>' +
        extraSVG(acc | 0) + hatSVG(hat | 0) + '</svg>';
    }
    colour = colour || PLAYER_COLOURS[0];
    face = ((face | 0) % FACE_COUNT + FACE_COUNT) % FACE_COUNT;
    var dark = shade(colour, -70);
    var ink = '#22223b';
    var eyes = '', mouth = '', extra = '';
    var eyeL = 'cx="38" cy="45"', eyeR = 'cx="62" cy="45"';
    switch (face) {
      case 0: // happy
        eyes = '<circle ' + eyeL + ' r="5" fill="' + ink + '"/><circle ' + eyeR + ' r="5" fill="' + ink + '"/>';
        mouth = '<path d="M36 60 Q50 74 64 60" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
        break;
      case 1: // big eyes, open mouth
        eyes = '<circle ' + eyeL + ' r="9" fill="#fff"/><circle ' + eyeR + ' r="9" fill="#fff"/>' +
          '<circle cx="40" cy="46" r="4.5" fill="' + ink + '"/><circle cx="64" cy="46" r="4.5" fill="' + ink + '"/>';
        mouth = '<ellipse cx="50" cy="66" rx="8" ry="7" fill="' + ink + '"/><ellipse cx="50" cy="69" rx="5" ry="3" fill="#ff8fa3"/>';
        break;
      case 2: // wink grin
        eyes = '<path d="M31 46 Q38 40 45 46" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
          '<circle ' + eyeR + ' r="5" fill="' + ink + '"/>';
        mouth = '<path d="M34 59 Q50 78 66 59 Z" fill="' + ink + '"/><path d="M40 62 Q50 67 60 62" stroke="#fff" stroke-width="3" fill="none"/>';
        break;
      case 3: // shades
        eyes = '<rect x="27" y="38" width="20" height="13" rx="5" fill="' + ink + '"/><rect x="53" y="38" width="20" height="13" rx="5" fill="' + ink + '"/>' +
          '<rect x="45" y="41" width="10" height="3" fill="' + ink + '"/>';
        mouth = '<path d="M40 63 Q52 70 62 61" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
        break;
      case 4: // sleepy
        eyes = '<path d="M31 46 Q38 51 45 46" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
          '<path d="M55 46 Q62 51 69 46" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
        mouth = '<circle cx="50" cy="65" r="4.5" fill="' + ink + '"/>';
        extra = '<text x="71" y="30" font-size="16" font-weight="700" fill="' + ink + '" font-family="Fredoka,sans-serif">z</text>';
        break;
      case 5: // tongue out
        eyes = '<circle ' + eyeL + ' r="5" fill="' + ink + '"/><circle ' + eyeR + ' r="5" fill="' + ink + '"/>';
        mouth = '<path d="M36 60 L64 60" stroke="' + ink + '" stroke-width="5" stroke-linecap="round"/>' +
          '<path d="M44 61 Q44 74 51 74 Q58 74 58 61 Z" fill="#ff6b81"/>';
        break;
      case 6: // surprised
        eyes = '<circle ' + eyeL + ' r="6" fill="#fff" stroke="' + ink + '" stroke-width="3"/><circle ' + eyeR + ' r="6" fill="#fff" stroke="' + ink + '" stroke-width="3"/>' +
          '<circle ' + eyeL + ' r="2.5" fill="' + ink + '"/><circle ' + eyeR + ' r="2.5" fill="' + ink + '"/>';
        mouth = '<ellipse cx="50" cy="66" rx="5" ry="7" fill="' + ink + '"/>';
        extra = '<path d="M30 33 L44 36 M56 36 L70 33" stroke="' + ink + '" stroke-width="4" stroke-linecap="round"/>';
        break;
      case 7: // cheeky
        eyes = '<circle ' + eyeL + ' r="5" fill="' + ink + '"/><circle ' + eyeR + ' r="5" fill="' + ink + '"/>' +
          '<circle cx="31" cy="58" r="6" fill="#ff8fa3" opacity=".75"/><circle cx="69" cy="58" r="6" fill="#ff8fa3" opacity=".75"/>';
        mouth = '<path d="M41 61 Q45 67 50 61 Q55 67 59 61" stroke="' + ink + '" stroke-width="4.5" fill="none" stroke-linecap="round"/>';
        break;
      case 8: // starry eyes
        eyes = '<path d="M38 37 l2.8 5.6 6.2 .9 -4.5 4.4 1.1 6.1 -5.6 -2.9 -5.6 2.9 1.1 -6.1 -4.5 -4.4 6.2 -.9 z" fill="#ffd23f" stroke="' + ink + '" stroke-width="2"/>' +
          '<path d="M62 37 l2.8 5.6 6.2 .9 -4.5 4.4 1.1 6.1 -5.6 -2.9 -5.6 2.9 1.1 -6.1 -4.5 -4.4 6.2 -.9 z" fill="#ffd23f" stroke="' + ink + '" stroke-width="2"/>';
        mouth = '<path d="M36 61 Q50 76 64 61 Z" fill="' + ink + '"/>';
        break;
      case 9: // kissy
        eyes = '<path d="M31 45 Q38 39 45 45" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M55 45 Q62 39 69 45" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
        mouth = '<path d="M46 58 Q54 61 48 64 Q55 67 46 70" stroke="' + ink + '" stroke-width="4.5" fill="none" stroke-linecap="round"/>';
        extra = '<path d="M74 58 c0 -4 6 -4 6 0 c0 -4 6 -4 6 0 c0 4 -6 8 -6 8 c0 0 -6 -4 -6 -8z" fill="#ff5d8f"/>';
        break;
      case 10: // grumpy
        eyes = '<circle ' + eyeL + ' r="5" fill="' + ink + '"/><circle ' + eyeR + ' r="5" fill="' + ink + '"/>';
        extra = '<path d="M28 34 L46 39 M72 34 L54 39" stroke="' + ink + '" stroke-width="5" stroke-linecap="round"/>';
        mouth = '<path d="M38 68 Q50 58 62 68" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
        break;
      case 11: // laughing
        eyes = '<path d="M31 47 L38 41 L45 47" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M55 47 L62 41 L69 47" stroke="' + ink + '" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
        mouth = '<path d="M32 57 Q50 84 68 57 Z" fill="' + ink + '"/><path d="M40 66 Q50 74 60 66 Q50 80 40 66 Z" fill="#ff8fa3"/>';
        break;
    }
    return '<svg class="avatar" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" style="overflow:visible" xmlns="http://www.w3.org/2000/svg">' +
      '<ellipse cx="50" cy="93" rx="30" ry="5" fill="rgba(0,0,0,.18)"/>' +
      '<path d="M50 8 C78 8 92 26 92 52 C92 76 74 90 50 90 C26 90 8 76 8 52 C8 26 22 8 50 8 Z" fill="' + colour + '" stroke="' + dark + '" stroke-width="5"/>' +
      '<path d="M26 26 Q34 17 46 16" stroke="rgba(255,255,255,.55)" stroke-width="6" fill="none" stroke-linecap="round"/>' +
      eyes + mouth + extra + extraSVG(acc | 0) + hatSVG(hat | 0) + '</svg>';
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- Drawing surface ----------
   * Draws a list of operations in logical units onto a canvas of any pixel size.
   * Ops: {k:'s', id, c, w, p:[x,y,x,y,...]} stroke, {k:'f', x, y, c} fill, {k:'c'} clear.
   */
  function Surface(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.scale = 1;
    this.ops = [];
    this.live = {}; // stroke id -> {op, drawn}
  }

  Surface.prototype.setPixelSize = function (pw, ph) {
    pw = Math.max(1, Math.round(pw)); ph = Math.max(1, Math.round(ph));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw; this.canvas.height = ph;
    }
    this.scale = pw / CANVAS_W;
    this.redraw();
  };

  Surface.prototype._blank = function () {
    var ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  };

  Surface.prototype._style = function (op) {
    var ctx = this.ctx, s = this.scale;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.strokeStyle = op.c; ctx.fillStyle = op.c;
    ctx.lineWidth = op.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  };

  // Draws stroke points from index `from` (exclusive of what's already drawn) up to `to`.
  Surface.prototype._strokeRange = function (op, from, to, finish) {
    var p = op.p, n = p.length / 2, ctx = this.ctx;
    if (n === 0) return;
    this._style(op);
    if (from === 0) {
      ctx.beginPath(); ctx.arc(p[0], p[1], op.w / 2, 0, Math.PI * 2); ctx.fill();
      from = 1;
    }
    if (to > from) {
      ctx.beginPath();
      for (var i = from; i < to; i++) {
        var x0 = p[(i - 1) * 2], y0 = p[(i - 1) * 2 + 1], x1 = p[i * 2], y1 = p[i * 2 + 1];
        var sx, sy;
        if (i === 1) { sx = x0; sy = y0; } else { sx = (p[(i - 2) * 2] + x0) / 2; sy = (p[(i - 2) * 2 + 1] + y0) / 2; }
        var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        ctx.moveTo(sx, sy); ctx.quadraticCurveTo(x0, y0, mx, my);
      }
      ctx.stroke();
    }
    if (finish && n > 1) {
      var lx = p[(n - 1) * 2], ly = p[(n - 1) * 2 + 1];
      var px = (p[(n - 2) * 2] + lx) / 2, py = (p[(n - 2) * 2 + 1] + ly) / 2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(lx, ly); ctx.stroke();
    }
  };

  Surface.prototype._drawOp = function (op) {
    if (op.k === 's') this._strokeRange(op, 0, op.p.length / 2, true);
    else if (op.k === 'f') this._fill(op);
    else if (op.k === 'c') this._blank();
  };

  Surface.prototype.redraw = function () {
    this._blank();
    for (var i = 0; i < this.ops.length; i++) this._drawOp(this.ops[i]);
    // Strokes still being drawn are already in ops; reset their progress markers.
    for (var id in this.live) this.live[id].drawn = this.live[id].op.p.length / 2;
  };

  Surface.prototype.setOps = function (ops) {
    this.ops = ops ? ops.slice() : [];
    this.live = {};
    this.redraw();
  };

  Surface.prototype.startStroke = function (id, colour, width, pts) {
    var op = { k: 's', id: id, c: colour, w: width, p: (pts || []).slice() };
    this.ops.push(op);
    this.live[id] = { op: op, drawn: 0 };
    this._strokeRange(op, 0, op.p.length / 2, false);
    this.live[id].drawn = op.p.length / 2;
    return op;
  };

  Surface.prototype.addPoints = function (id, pts) {
    var s = this.live[id];
    if (!s) return;
    for (var i = 0; i < pts.length; i++) s.op.p.push(pts[i]);
    var n = s.op.p.length / 2;
    this._strokeRange(s.op, s.drawn, n, false);
    s.drawn = n;
  };

  Surface.prototype.endStroke = function (id) {
    var s = this.live[id];
    if (!s) return;
    var n = s.op.p.length / 2;
    if (n > 1) {
      // Draw only the tail segment.
      var op = s.op, p = op.p, ctx = this.ctx;
      this._style(op);
      var lx = p[(n - 1) * 2], ly = p[(n - 1) * 2 + 1];
      var px = (p[(n - 2) * 2] + lx) / 2, py = (p[(n - 2) * 2 + 1] + ly) / 2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(lx, ly); ctx.stroke();
    }
    delete this.live[id];
  };

  Surface.prototype.fill = function (x, y, colour) {
    var op = { k: 'f', x: x, y: y, c: colour };
    this.ops.push(op);
    this._fill(op);
    return op;
  };

  Surface.prototype.clear = function () {
    this.ops.push({ k: 'c' });
    this.live = {};
    this._blank();
  };

  Surface.prototype.undo = function () {
    // Undo the last finished operation (ignore a stroke still in progress).
    for (var i = this.ops.length - 1; i >= 0; i--) {
      var op = this.ops[i];
      if (op.k === 's' && this.live[op.id]) continue;
      this.ops.splice(i, 1);
      this.redraw();
      return true;
    }
    return false;
  };

  // Scanline flood fill with a colour tolerance, then grows one pixel to cover anti-aliased edges.
  Surface.prototype._fill = function (op) {
    var W = this.canvas.width, H = this.canvas.height;
    var sx = Math.floor(op.x * this.scale), sy = Math.floor(op.y * this.scale);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    var ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var img = ctx.getImageData(0, 0, W, H);
    var d = img.data;
    var n = parseInt(op.c.slice(1), 16);
    var fr = n >> 16, fg = (n >> 8) & 255, fb = n & 255;
    var si = (sy * W + sx) * 4;
    var tr = d[si], tg = d[si + 1], tb = d[si + 2];
    if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 6) return;
    var TOL = 110;
    var mask = new Uint8Array(W * H);
    function match(i) {
      var j = i * 4;
      return Math.abs(d[j] - tr) + Math.abs(d[j + 1] - tg) + Math.abs(d[j + 2] - tb) <= TOL;
    }
    var stack = [sx, sy];
    while (stack.length) {
      var y = stack.pop(), x = stack.pop();
      var i = y * W + x;
      while (x >= 0 && !mask[i] && match(i)) { x--; i--; }
      x++; i++;
      var up = false, down = false;
      while (x < W && !mask[i] && match(i)) {
        mask[i] = 1;
        if (y > 0) {
          var iu = i - W;
          if (!mask[iu] && match(iu)) { if (!up) { stack.push(x, y - 1); up = true; } } else up = false;
        }
        if (y < H - 1) {
          var idn = i + W;
          if (!mask[idn] && match(idn)) { if (!down) { stack.push(x, y + 1); down = true; } } else down = false;
        }
        x++; i++;
      }
    }
    // Paint, growing by one pixel.
    for (var yy = 0; yy < H; yy++) {
      var row = yy * W;
      for (var xx = 0; xx < W; xx++) {
        var k = row + xx;
        if (mask[k] || (xx > 0 && mask[k - 1]) || (xx < W - 1 && mask[k + 1]) ||
            (yy > 0 && mask[k - W]) || (yy < H - 1 && mask[k + W])) {
          var q = k * 4;
          d[q] = fr; d[q + 1] = fg; d[q + 2] = fb; d[q + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  /* ---------- Replay: redraws a finished drawing stroke by stroke over `ms` milliseconds ---------- */
  function Replay(surface, ops, ms, onDone) {
    var total = 0;
    ops.forEach(function (o) { total += o.k === 's' ? Math.max(1, o.p.length / 2) : 6; });
    var start = performance.now(), opIndex = 0, pointIndex = 0, stopped = false, sid = 0;
    surface.setOps([]);
    function frame() {
      if (stopped) return;
      var budget = Math.ceil(total * Math.min(1, (performance.now() - start) / ms));
      var done = 0;
      // Count work already drawn.
      for (var i = 0; i < opIndex; i++) done += ops[i].k === 's' ? Math.max(1, ops[i].p.length / 2) : 6;
      done += pointIndex;
      while (done < budget && opIndex < ops.length) {
        var o = ops[opIndex];
        if (o.k === 's') {
          var n = o.p.length / 2;
          var take = Math.min(n - pointIndex, budget - done);
          if (pointIndex === 0) { sid++; surface.startStroke('r' + sid, o.c, o.w, o.p.slice(0, 2)); pointIndex = 1; take--; done++; }
          if (take > 0) { surface.addPoints('r' + sid, o.p.slice(pointIndex * 2, (pointIndex + take) * 2)); pointIndex += take; done += take; }
          if (pointIndex >= n) { surface.endStroke('r' + sid); opIndex++; pointIndex = 0; }
        } else {
          if (o.k === 'f') surface.fill(o.x, o.y, o.c); else surface.clear();
          opIndex++; done += 6;
        }
      }
      if (opIndex >= ops.length) { if (onDone) onDone(); return; }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return { stop: function () { stopped = true; } };
  }

  global.DN = {
    Replay: Replay,
    CANVAS_W: CANVAS_W, CANVAS_H: CANVAS_H,
    PLAYER_COLOURS: PLAYER_COLOURS, INK_COLOURS: INK_COLOURS, INK_EXTRA: INK_EXTRA, ERASER: ERASER, REACTIONS: REACTIONS,
    BRUSH_SIZES: BRUSH_SIZES, FACE_COUNT: FACE_COUNT, HAT_COUNT: HAT_COUNT, EXTRA_COUNT: EXTRA_COUNT,
    HAT_NAMES: HAT_NAMES, EXTRA_NAMES: EXTRA_NAMES, EMOTES: EMOTES,
    avatarSVG: avatarSVG, okPhoto: okPhoto, escapeHtml: escapeHtml, shade: shade,
    Surface: Surface
  };
})(window);
