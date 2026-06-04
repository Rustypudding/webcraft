var $ = function (sel) { return document.querySelector(sel); };

var gridCountSlider = $('#gridCount');
var gridCountValue = $('#gridCountValue');
var digTimeSlider = $('#digTime');
var digTimeValue = $('#digTimeValue');
var particleDensitySlider = $('#particleDensity');
var particleDensityValue = $('#particleDensityValue');
var bgOffsetXSlider = $('#bgOffsetX');
var bgOffsetXValue = $('#bgOffsetXValue');
var bgOffsetYSlider = $('#bgOffsetY');
var bgOffsetYValue = $('#bgOffsetYValue');
var bgZoomSlider = $('#bgZoom');
var bgZoomValue = $('#bgZoomValue');
var bgImageInput = $('#bgImageInput');
var uploadLabel = $('#uploadLabel');
var preview = $('#preview');
var clearBgBtn = $('#clearBg');
var activateBtn = $('#activateBtn');
var deactivateBtn = $('#deactivateBtn');
var resetBtn = $('#resetBtn');
var statusEl = $('#status');
var previewSection = $('#previewSection');
var previewCanvas = $('#previewCanvas');

var bgImageDataUrl = null;
var previewImg = null;
var viewportW = 1920;
var viewportH = 1080;

function setStatus(text, type) {
  statusEl.textContent = text;
  statusEl.className = 'status ' + (type || '');
}

function loadSettings() {
  chrome.storage.local.get({
    gridCount: 70,
    digTime: 3,
    particleDensity: 1,
    bgOffsetX: 0,
    bgOffsetY: 0,
    bgZoom: 1,
    bgImage: null,
    enabled: false,
    viewportW: 1920,
    viewportH: 1080,
  }, function (result) {
    gridCountSlider.value = result.gridCount;
    gridCountValue.textContent = result.gridCount;
    digTimeSlider.value = result.digTime;
    digTimeValue.textContent = result.digTime;
    particleDensitySlider.value = result.particleDensity;
    particleDensityValue.textContent = result.particleDensity;
    bgOffsetXSlider.value = result.bgOffsetX;
    bgOffsetXValue.textContent = result.bgOffsetX;
    bgOffsetYSlider.value = result.bgOffsetY;
    bgOffsetYValue.textContent = result.bgOffsetY;
    bgZoomSlider.value = result.bgZoom;
    bgZoomValue.textContent = result.bgZoom;
    bgImageDataUrl = result.bgImage;
    viewportW = result.viewportW || 1920;
    viewportH = result.viewportH || 1080;
    if (bgImageDataUrl) {
      uploadLabel.textContent = '已上传';
      preview.innerHTML = '<img src="' + bgImageDataUrl + '" alt="preview">';
      clearBgBtn.style.display = '';
    } else {
      uploadLabel.textContent = '点击上传';
      preview.innerHTML = '';
      clearBgBtn.style.display = 'none';
    }
    if (result.enabled) {
      setStatus('已启动', 'active');
    }
    renderPreview();
  });
}

function saveSetting(key, value) {
  var obj = {};
  obj[key] = value;
  chrome.storage.local.set(obj);
}

function getSettings() {
  return {
    gridCount: parseInt(gridCountSlider.value),
    digTime: parseFloat(digTimeSlider.value),
    particleDensity: parseFloat(particleDensitySlider.value),
    bgOffsetX: parseInt(bgOffsetXSlider.value),
    bgOffsetY: parseInt(bgOffsetYSlider.value),
    bgZoom: parseFloat(bgZoomSlider.value),
  };
}

// --- preview rendering ---
function renderPreview() {
  if (!bgImageDataUrl) {
    previewSection.style.display = 'none';
    previewImg = null;
    return;
  }
  previewSection.style.display = '';

  var canvas = previewCanvas;
  var pw = Math.min(280, window.innerWidth - 32);
  var ctx = canvas.getContext('2d');

  function draw() {
    if (!previewImg) return;
    var imgW = previewImg.naturalWidth;
    var imgH = previewImg.naturalHeight;

    // Fit image in preview width, maintain aspect ratio
    var fitScale = pw / imgW;
    var drawW = pw;
    var drawH = imgH * fitScale;

    canvas.width = pw;
    canvas.height = drawH;

    ctx.clearRect(0, 0, pw, drawH);

    // Zoom / offset params
    var zoom = parseFloat(bgZoomSlider.value) || 1;
    var oxPct = parseInt(bgOffsetXSlider.value) || 0;
    var oyPct = parseInt(bgOffsetYSlider.value) || 0;

    var vw = viewportW;
    var vh = viewportH;
    var baseScale = Math.max(vw / imgW, vh / imgH);
    var effScale = baseScale * zoom;
    var visW = vw / effScale;
    var visH = vh / effScale;
    var oxRange = (imgW - visW) / 2;
    var oyRange = (imgH - visH) / 2;
    var imgOX = (imgW - visW) / 2 + (oxPct / 100) * oxRange;
    var imgOY = (imgH - visH) / 2 + (oyPct / 100) * oyRange;

    // Draw image
    ctx.drawImage(previewImg, 0, 0, drawW, drawH);

    // Draw viewport rectangle
    var rx = imgOX * fitScale;
    var ry = imgOY * fitScale;
    var rw = visW * fitScale;
    var rh = visH * fitScale;

    // Semi-transparent overlay outside viewport
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, drawW, ry);
    ctx.fillRect(0, ry + rh, drawW, drawH - ry - rh);
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, drawW - rx - rw, rh);

    // Viewport border
    ctx.strokeStyle = '#ff4444';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    // Corner markers
    var cm = 8;
    ctx.fillStyle = '#ff4444';
    ctx.fillRect(rx - 1, ry - 1, cm, 3);
    ctx.fillRect(rx - 1, ry - 1, 3, cm);
    ctx.fillRect(rx + rw - cm + 1, ry - 1, cm, 3);
    ctx.fillRect(rx + rw - 2, ry - 1, 3, cm);
    ctx.fillRect(rx - 1, ry + rh - 2, cm, 3);
    ctx.fillRect(rx - 1, ry + rh - cm + 1, 3, cm);
    ctx.fillRect(rx + rw - cm + 1, ry + rh - 2, cm, 3);
    ctx.fillRect(rx + rw - 2, ry + rh - cm + 1, 3, cm);
  }

  if (previewImg) {
    draw();
  } else {
    previewImg = new Image();
    previewImg.onload = function () { draw(); };
    previewImg.src = bgImageDataUrl;
  }
}

// --- activate / deactivate ---
async function injectContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'reset' });
    return true;
  } catch (e) { /* not loaded */ }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['content.js'],
    });
    await chrome.scripting.insertCSS({
      target: { tabId: tabId },
      files: ['content.css'],
    });
    await new Promise(function (r) { setTimeout(r, 200); });
    return true;
  } catch (e) {
    return false;
  }
}

async function activate() {
  if (!bgImageDataUrl) {
    setStatus('请先上传背景图', 'error');
    return;
  }
  setStatus('正在启动...', 'active');

  var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  var tab = tabs[0];
  if (!tab || !tab.id) {
    setStatus('无法获取当前标签页', 'error');
    return;
  }

  var ok = await injectContentScript(tab.id);
  if (!ok) {
    setStatus('无法在此页面运行（不支持 chrome:// 页面）', 'error');
    return;
  }

  var settings = getSettings();

  chrome.storage.local.set({
    gridCount: settings.gridCount,
    digTime: settings.digTime,
    particleDensity: settings.particleDensity,
    bgOffsetX: settings.bgOffsetX,
    bgOffsetY: settings.bgOffsetY,
    bgZoom: settings.bgZoom,
    bgImage: bgImageDataUrl,
    enabled: true,
  }, function () {
    setStatus('已启动', 'active');
    try {
      chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 60 }, function (dataUrl) {
        if (!chrome.runtime.lastError && dataUrl) {
          chrome.storage.local.set({ screenshot: dataUrl });
        }
      });
    } catch (e) { /* optional */ }
  });
}

function deactivate() {
  chrome.storage.local.set({ enabled: false }, function () {
    setStatus('已停用', 'inactive');
  });
}

function resetGrid() {
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var tab = tabs[0];
    if (tab && tab.id) {
      chrome.tabs.sendMessage(tab.id, { action: 'reset' }).catch(function () {});
    }
  });
  setStatus('已重置', 'active');
  setTimeout(function () { setStatus('已启动', 'active'); }, 1000);
}

// --- event bindings ---
gridCountSlider.addEventListener('input', function () {
  gridCountValue.textContent = gridCountSlider.value;
  saveSetting('gridCount', parseInt(gridCountSlider.value));
});

digTimeSlider.addEventListener('input', function () {
  digTimeValue.textContent = digTimeSlider.value;
  saveSetting('digTime', parseFloat(digTimeSlider.value));
});

particleDensitySlider.addEventListener('input', function () {
  particleDensityValue.textContent = particleDensitySlider.value;
  saveSetting('particleDensity', parseFloat(particleDensitySlider.value));
});

bgOffsetXSlider.addEventListener('input', function () {
  bgOffsetXValue.textContent = bgOffsetXSlider.value;
  saveSetting('bgOffsetX', parseInt(bgOffsetXSlider.value));
  renderPreview();
});

bgOffsetYSlider.addEventListener('input', function () {
  bgOffsetYValue.textContent = bgOffsetYSlider.value;
  saveSetting('bgOffsetY', parseInt(bgOffsetYSlider.value));
  renderPreview();
});

bgZoomSlider.addEventListener('input', function () {
  bgZoomValue.textContent = bgZoomSlider.value;
  saveSetting('bgZoom', parseFloat(bgZoomSlider.value));
  renderPreview();
});

bgImageInput.addEventListener('change', function () {
  var file = bgImageInput.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () {
    bgImageDataUrl = reader.result;
    uploadLabel.textContent = '已上传';
    preview.innerHTML = '<img src="' + bgImageDataUrl + '" alt="preview">';
    clearBgBtn.style.display = '';
    previewImg = null;
    saveSetting('bgImage', bgImageDataUrl);
    renderPreview();
  };
  reader.readAsDataURL(file);
});

clearBgBtn.addEventListener('click', function () {
  bgImageDataUrl = null;
  bgImageInput.value = '';
  uploadLabel.textContent = '点击上传';
  preview.innerHTML = '';
  clearBgBtn.style.display = 'none';
  previewImg = null;
  saveSetting('bgImage', null);
  renderPreview();
});

activateBtn.addEventListener('click', activate);
deactivateBtn.addEventListener('click', deactivate);
resetBtn.addEventListener('click', resetGrid);

loadSettings();
