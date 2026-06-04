(function () {
  if (window.__webcraft_loaded) return;
  window.__webcraft_loaded = true;

  var canvas, ctx;
  var cells = [];
  var cellSize = 0;
  var cols = 0;
  var rows = 0;
  var crackImages = [];
  var bgImageEl = null;
  var screenshotImg = null;
  var particles = [];
  var animId = null;
  var active = false;

  // --- settings ---
  var gridCount = 70;
  var digTime = 3;
  var particleDensity = 1;
  var bgOffsetX = 0;
  var bgOffsetY = 0;
  var bgZoom = 1;

  // --- mouse / dig state ---
  var mouseDown = false;
  var digCell = null;
  var digStart = 0;
  var digFrame = 0;
  var lastParticleTime = 0;

  // --- helpers ---
  function loadImg(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { return resolve(img); };
      img.onerror = reject;
      img.src = url;
    });
  }

  function preloadCrackImages() {
    var ps = [];
    for (var i = 1; i <= 10; i++) {
      var url = chrome.runtime.getURL("image/" + i + ".png");
      ps.push(loadImg(url));
    }
    return Promise.all(ps).then(function (imgs) {
      crackImages = imgs;
    });
  }

  function loadBg(dataUrl) {
    bgImageEl = null;
    if (!dataUrl) return Promise.resolve();
    return loadImg(dataUrl).then(function (img) { bgImageEl = img; }).catch(function () {});
  }

  function loadScreenshot(dataUrl) {
    screenshotImg = null;
    _scCanvas = null;
    _scCtx = null;
    if (!dataUrl) return Promise.resolve();
    return loadImg(dataUrl).then(function (img) { screenshotImg = img; }).catch(function () {});
  }

  // --- grid ---
  function recalcGrid() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    cellSize = Math.sqrt((vw * vh) / gridCount);
    cols = Math.ceil(vw / cellSize);
    rows = Math.ceil(vh / cellSize);

    var oldCells = cells;
    cells = [];
    for (var r = 0; r < rows; r++) {
      cells[r] = [];
      for (var c = 0; c < cols; c++) {
        var st = 0;
        if (oldCells[r] && oldCells[r][c] && oldCells[r][c].digState > 10) st = 11;
        cells[r][c] = {
          digState: st,
          x: c * cellSize,
          y: r * cellSize,
          w: cellSize,
          h: cellSize,
        };
      }
    }
  }

  function cellAt(mx, my) {
    var c = Math.floor(mx / cellSize);
    var r = Math.floor(my / cellSize);
    if (r >= 0 && r < rows && c >= 0 && c < cols) return { r: r, c: c };
    return null;
  }

  // --- particles ---
  function spawnParticles(cell, count) {
    if (count === undefined) count = 4 + Math.floor(Math.random() * 5);
    var clr = sampleColor(cell);
    var baseSz = cellSize / 16;

    for (var i = 0; i < count; i++) {
      var px = cell.x + Math.random() * cell.w;
      var py = cell.y + Math.random() * cell.h;
      // Random size: 1x, 2x, or 3x base size
      var sizeMul = 1 + Math.floor(Math.random() * 3);
      var sz = baseSz * sizeMul;
      particles.push({
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * cellSize * 0.030,
        vy: -(Math.random() * cellSize * 0.05 + cellSize * 0.015),
        gy: cellSize * 0.004,
        life: 1,
        color: clr,
        size: sz,
      });
    }
  }

  var _scCanvas, _scCtx;
  function sampleColor(cell) {
    if (!screenshotImg) return "#333";
    if (!_scCanvas) {
      _scCanvas = document.createElement("canvas");
      _scCtx = _scCanvas.getContext("2d");
      _scCanvas.width = screenshotImg.naturalWidth;
      _scCanvas.height = screenshotImg.naturalHeight;
      _scCtx.drawImage(screenshotImg, 0, 0);
    }
    var sx = ((cell.x + cell.w / 2) / window.innerWidth) * _scCanvas.width;
    var sy = ((cell.y + cell.h / 2) / window.innerHeight) * _scCanvas.height;
    try {
      var d = _scCtx.getImageData(Math.floor(sx), Math.floor(sy), 1, 1).data;
      return "rgb(" + d[0] + "," + d[1] + "," + d[2] + ")";
    } catch (e) {
      return "#333";
    }
  }

  // --- canvas ---
  function sizeCanvas() {
    var dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function createCanvas() {
    canvas = document.createElement("canvas");
    canvas.id = "__webcraft_canvas";
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    sizeCanvas();
  }

  function destroyCanvas() {
    if (canvas) { canvas.remove(); canvas = null; ctx = null; }
  }

  // --- event handlers ---
  function onDown(e) {
    if (!active) return;
    mouseDown = true;
    var cell = cellAt(e.clientX, e.clientY);
    if (!cell || cells[cell.r][cell.c].digState > 10) {
      // Pressed outside grid or on already-dug cell — track hold state,
      // but no dig target until they move onto an undug cell
      digCell = null;
      digFrame = 0;
      return;
    }

    digCell = cell;
    digStart = performance.now();
    digFrame = 0;
  }

  function onMove(e) {
    if (!active || !mouseDown) return;
    var cell = cellAt(e.clientX, e.clientY);

    if (!digCell || !cell || cell.r !== digCell.r || cell.c !== digCell.c) {
      resetDigCell();
      if (cell && cells[cell.r][cell.c].digState < 11) {
        digCell = cell;
        digStart = performance.now();
        digFrame = 0;
      } else {
        digCell = null;
      }
    }
  }

  function onUp() {
    resetDigCell();
    mouseDown = false;
    digCell = null;
  }

  function resetDigCell() {
    if (!digCell) return;
    var c = cells[digCell.r][digCell.c];
    if (c.digState > 0 && c.digState <= 10) c.digState = 0;
    digFrame = 0;
  }

  function onResize() {
    if (!active || !canvas) return;
    sizeCanvas();
    recalcGrid();
  }

  function bindEvents() {
    canvas.addEventListener("mousedown", onDown);
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseup", onUp);
    canvas.addEventListener("mouseleave", onUp);
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    window.addEventListener("resize", onResize);
  }

  // --- update ---
  function update(now) {
    if (mouseDown && digCell) {
      var cell = cells[digCell.r][digCell.c];
      if (cell.digState <= 10) {
        var elapsed = now - digStart;
        var fd = (digTime * 1000) / 10;
        var fp = 1 + Math.floor(elapsed / fd);
        var next = Math.min(11, fp);

        if (next > digFrame) {
          // Big burst on crack frame advance
          spawnParticles(cell, 10 + Math.floor(Math.random() * 12));
          digFrame = next;
          cell.digState = next;
          if (next > 10) {
            digCell = null;
            digFrame = 0;
            // keep mouseDown=true so moving to another cell continues digging
          }
        }

        // Continuous particle spawning while mouse held
        var interval = (1000 / (particleDensity * 10)); // default 100ms
        if (now - lastParticleTime >= interval) {
          spawnParticles(cell, 2 + Math.floor(Math.random() * 4));
          lastParticleTime = now;
        }
      }
    }

    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.vy += p.gy;
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.025;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  // --- draw ---
  function draw(ts) {
    if (!active) return;

    update(ts);

    var cw = canvas.width;
    var ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var cell = cells[r][c];
        if (cell.digState === 0) continue;
        if (cell.digState > 0 && cell.digState <= 10) {
          var img = crackImages[cell.digState - 1];
          if (img) ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h);
        } else if (cell.digState > 10) {
          if (bgImageEl) {
            var bgW = bgImageEl.naturalWidth;
            var bgH = bgImageEl.naturalHeight;
            var vw = window.innerWidth;
            var vh = window.innerHeight;
            var baseScale = Math.max(vw / bgW, vh / bgH);
            var effScale = baseScale * bgZoom;
            var visW = vw / effScale;
            var visH = vh / effScale;
            // Constrained offsets: ox in [0, bgW-visW], oy in [0, bgH-visH]
            var oxRange = (bgW - visW) / 2;
            var oyRange = (bgH - visH) / 2;
            var ox = (bgW - visW) / 2 + (bgOffsetX / 100) * oxRange;
            var oy = (bgH - visH) / 2 + (bgOffsetY / 100) * oyRange;
            var sx = ox + (cell.x / vw) * visW;
            var sy = oy + (cell.y / vh) * visH;
            var sww = (cell.w / vw) * visW;
            var shh = (cell.h / vh) * visH;
            ctx.drawImage(bgImageEl, sx, sy, sww, shh, cell.x, cell.y, cell.w, cell.h);
          } else {
            ctx.fillStyle = "rgba(20,20,30,0.85)";
            ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
          }
        }
      }
    }

    // --- inner shadow: depth illusion on edges of dug regions ---
    var sw2 = Math.max(2, cellSize * 0.10);

    function dugAt(rr, cc) {
      return rr >= 0 && rr < rows && cc >= 0 && cc < cols && cells[rr][cc].digState > 10;
    }

    var drawnCorners = {};

    for (var rr = 0; rr < rows; rr++) {
      for (var cc = 0; cc < cols; cc++) {
        var cl = cells[rr][cc];
        if (cl.digState < 11) continue;

        var topDug = dugAt(rr - 1, cc);
        var botDug = dugAt(rr + 1, cc);
        var leftDug = dugAt(rr, cc - 1);
        var rightDug = dugAt(rr, cc + 1);

        // Determine which corners need 3-of-4 round treatment
        // Each: {edge, cx, cy, a0, a1} — quarter-circle arc in non-dug quadrant
        var roundedCorners = [];

        // --- Top-left corner: TL=(rr-1,cc-1) TR=(rr-1,cc) BL=(rr,cc-1) BR=this ---
        // Non-dug TR(Q1)→opp Q3; Non-dug BL(Q3)→opp Q1
        var tl = dugAt(rr - 1, cc - 1), tr = topDug, bl = leftDug;
        var dc = (tl?1:0)+(tr?1:0)+(bl?1:0)+1;
        if (dc === 3) {
          if (!tr) roundedCorners.push({edge:'top', cx:cl.x, cy:cl.y, a0:Math.PI/2, a1:Math.PI});       // TR non-dug→Q3
          if (!bl) roundedCorners.push({edge:'left', cx:cl.x, cy:cl.y, a0:-Math.PI/2, a1:0});           // BL non-dug→Q1
        }

        // --- Top-right corner: TL=topDug TR=(rr-1,cc+1) BL=this BR=rightDug ---
        // Non-dug TL(Q2)→opp Q4; Non-dug BR(Q4)→opp Q2
        var tr2 = dugAt(rr - 1, cc + 1);
        dc = (tr?1:0)+(tr2?1:0)+1+(rightDug?1:0);
        if (dc === 3) {
          if (!tr) roundedCorners.push({edge:'top', cx:cl.x+cl.w, cy:cl.y, a0:0, a1:Math.PI/2});         // TL non-dug→Q4
          if (!rightDug) roundedCorners.push({edge:'right', cx:cl.x+cl.w, cy:cl.y, a0:Math.PI, a1:3*Math.PI/2}); // BR non-dug→Q2
        }

        // --- Bottom-left corner: TL=leftDug TR=this BL=(rr+1,cc-1) BR=botDug ---
        // Non-dug TL(Q2)→opp Q4; Non-dug BR(Q4)→opp Q2
        var bl2 = dugAt(rr + 1, cc - 1);
        dc = (leftDug?1:0)+1+(bl2?1:0)+(botDug?1:0);
        if (dc === 3) {
          if (!leftDug) roundedCorners.push({edge:'left', cx:cl.x, cy:cl.y+cl.h, a0:0, a1:Math.PI/2});         // TL non-dug→Q4
          if (!botDug) roundedCorners.push({edge:'bottom', cx:cl.x, cy:cl.y+cl.h, a0:Math.PI, a1:3*Math.PI/2}); // BR non-dug→Q2
        }

        // --- Bottom-right corner: TL=this TR=rightDug BL=botDug BR=(rr+1,cc+1) ---
        // Non-dug TR(Q1)→opp Q3; Non-dug BL(Q3)→opp Q1
        var br2 = dugAt(rr + 1, cc + 1);
        dc = 1+(rightDug?1:0)+(botDug?1:0)+(br2?1:0);
        if (dc === 3) {
          if (!rightDug) roundedCorners.push({edge:'right', cx:cl.x+cl.w, cy:cl.y+cl.h, a0:Math.PI/2, a1:Math.PI});    // TR non-dug→Q3
          if (!botDug) roundedCorners.push({edge:'bottom', cx:cl.x+cl.w, cy:cl.y+cl.h, a0:-Math.PI/2, a1:0});          // BL non-dug→Q1
        }

        // --- Draw edge shadows (full length, quarter-circles fill corners in adjacent cells) ---
        if (!topDug) {
          var tg = ctx.createLinearGradient(cl.x, cl.y, cl.x, cl.y + sw2);
          tg.addColorStop(0, "rgba(0,0,0,0.55)");
          tg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = tg; ctx.fillRect(cl.x, cl.y, cl.w, sw2);
        }
        if (!botDug) {
          var bg = ctx.createLinearGradient(cl.x, cl.y + cl.h - sw2, cl.x, cl.y + cl.h);
          bg.addColorStop(0, "rgba(0,0,0,0)");
          bg.addColorStop(1, "rgba(0,0,0,0.55)");
          ctx.fillStyle = bg; ctx.fillRect(cl.x, cl.y + cl.h - sw2, cl.w, sw2);
        }
        if (!leftDug) {
          var lg = ctx.createLinearGradient(cl.x, cl.y, cl.x + sw2, cl.y);
          lg.addColorStop(0, "rgba(0,0,0,0.55)");
          lg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = lg; ctx.fillRect(cl.x, cl.y, sw2, cl.h);
        }
        if (!rightDug) {
          var rg = ctx.createLinearGradient(cl.x + cl.w - sw2, cl.y, cl.x + cl.w, cl.y);
          rg.addColorStop(0, "rgba(0,0,0,0)");
          rg.addColorStop(1, "rgba(0,0,0,0.55)");
          ctx.fillStyle = rg; ctx.fillRect(cl.x + cl.w - sw2, cl.y, sw2, cl.h);
        }

        // --- Draw quarter-circle corner shadows (dedup: same corner drawn by 2 cells) ---
        for (var ri2 = 0; ri2 < roundedCorners.length; ri2++) {
          var rc2 = roundedCorners[ri2];
          var key = Math.round(rc2.cx) + ',' + Math.round(rc2.cy) + ',' + rc2.a0.toFixed(3) + ',' + rc2.a1.toFixed(3);
          if (drawnCorners[key]) continue;
          drawnCorners[key] = true;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(rc2.cx, rc2.cy);
          ctx.arc(rc2.cx, rc2.cy, sw2, rc2.a0, rc2.a1);
          ctx.closePath();
          ctx.clip();
          var rad = ctx.createRadialGradient(rc2.cx, rc2.cy, 0, rc2.cx, rc2.cy, sw2);
          rad.addColorStop(0, "rgba(0,0,0,0.55)");
          rad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = rad;
          ctx.fillRect(rc2.cx - sw2, rc2.cy - sw2, sw2 * 2, sw2 * 2);
          ctx.restore();
        }
      }
    }

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 0.5;
    for (var rr = 0; rr <= rows; rr++) {
      var y = rr * cellSize;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke();
    }
    for (var cc = 0; cc <= cols; cc++) {
      var x = cc * cellSize;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke();
    }

    for (var pi = 0; pi < particles.length; pi++) {
      var pp = particles[pi];
      ctx.fillStyle = pp.color;
      ctx.globalAlpha = pp.life;
      var hs = pp.size / 2;
      ctx.fillRect(pp.x - hs, pp.y - hs, pp.size, pp.size);
    }
    ctx.globalAlpha = 1;

    animId = requestAnimationFrame(draw);
  }

  // --- activate / deactivate ---
  function activate_() {
    if (active) deactivate_();
    active = true;
    createCanvas();
    recalcGrid();
    bindEvents();
    animId = requestAnimationFrame(draw);
  }

  function deactivate_() {
    active = false;
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    destroyCanvas();
    cells = [];
    particles = [];
    digCell = null;
    mouseDown = false;
    digFrame = 0;
  }

  function resetAll() {
    for (var r = 0; r < rows; r++)
      for (var c = 0; c < cols; c++)
        cells[r][c].digState = 0;
    particles = [];
  }

  // --- load settings from storage & activate ---
  function loadAndActivate() {
    chrome.storage.local.get(["gridCount", "digTime", "bgImage", "enabled", "particleDensity", "bgOffsetX", "bgOffsetY", "bgZoom"], function (result) {
      if (!result.enabled) return;

      gridCount = result.gridCount || 70;
      digTime = result.digTime || 3;
      particleDensity = result.particleDensity || 1;
      bgOffsetX = result.bgOffsetX || 0;
      bgOffsetY = result.bgOffsetY || 0;
      bgZoom = result.bgZoom || 1;
      // Save viewport size for popup preview
      chrome.storage.local.set({ viewportW: window.innerWidth, viewportH: window.innerHeight });

      preloadCrackImages().then(function () {
        return loadBg(result.bgImage);
      }).then(function () {
        return loadScreenshot(result.screenshot);
      }).then(function () {
        activate_();
      }).catch(function (e) {
        console.error("[Webcraft] init error:", e);
        activate_();
      });
    });
  }

  // --- watch storage for changes ---
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local") return;

    if (changes.enabled) {
      if (changes.enabled.newValue) {
        // Re-read all settings and activate
        loadAndActivate();
      } else {
        deactivate_();
      }
    }

    if (changes.bgImage && active) {
      loadBg(changes.bgImage.newValue);
    }

    if (changes.gridCount && active) {
      gridCount = changes.gridCount.newValue || 70;
      recalcGrid();
    }

    if (changes.digTime && active) {
      digTime = changes.digTime.newValue || 3;
    }

    if (changes.particleDensity && active) {
      particleDensity = changes.particleDensity.newValue || 1;
    }

    if (changes.bgOffsetX && active) {
      bgOffsetX = changes.bgOffsetX.newValue || 0;
    }

    if (changes.bgOffsetY && active) {
      bgOffsetY = changes.bgOffsetY.newValue || 0;
    }

    if (changes.bgZoom && active) {
      bgZoom = changes.bgZoom.newValue || 1;
    }

    if (changes.screenshot && active) {
      loadScreenshot(changes.screenshot.newValue);
    }
  });

  // --- check on load (in case popup set enabled before this script loaded) ---
  loadAndActivate();

  // --- also listen for legacy messages from popup ---
  chrome.runtime.onMessage.addListener(function (msg, sender, respond) {
    if (msg.action === "reset") {
      resetAll();
      respond({ success: true });
      return;
    }
    respond({ success: false });
  });
})();
