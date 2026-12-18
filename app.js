/* ==========================================================================
   Quick File Converter — app.js
   Image · Images ↔ PDF · PDF merge/split · Audio converter & trimmer.
   Everything runs in the browser: no uploads, no storage. Page views are counted
   with Google Analytics 4 (gtag.js in index.html).
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  function $(id) { return document.getElementById(id); }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function fmtBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    if (bytes === 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = clamp(Math.floor(Math.log(bytes) / Math.log(1024)), 0, 3);
    var v = bytes / Math.pow(1024, i);
    var s = i === 0 ? String(Math.round(v)) : (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
    return s + ' ' + units[i];
  }

  function fmtTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function fmtClock(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function baseName(name) {
    var n = String(name || 'file');
    var dot = n.lastIndexOf('.');
    return dot > 0 ? n.slice(0, dot) : n;
  }

  function extOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function kb(k) { return Math.round(k / 1024) + ' KB'; }

  function readArrayBuffer(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('The file could not be read.')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  function showError(el, message) {
    if (!el) return;
    if (!message) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = message;
    el.hidden = false;
  }

  function showNote(el, message, kind) {
    if (!el) return;
    if (!message) { el.hidden = true; el.textContent = ''; el.className = 'notice'; return; }
    el.textContent = message;
    el.className = 'notice' + (kind ? ' is-' + kind : '');
    el.hidden = false;
  }

  function setStatus(el, message) {
    if (el) el.textContent = message || '';
  }

  function setBusy(button, busy, busyLabel) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.textContent = busyLabel || 'Working…';
      button.classList.add('is-busy');
      button.disabled = true;
    } else {
      if (button.dataset.label) button.textContent = button.dataset.label;
      button.classList.remove('is-busy');
      button.disabled = false;
    }
  }

  function fail(err) {
    console.error(err);
    var msg = err && err.message ? err.message : String(err);
    return msg;
  }

  /* ------------------------------------------------------------------ */
  /* Theme                                                               */
  /* ------------------------------------------------------------------ */

  var THEME_KEY = 'qfc-theme';

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var btn = $('theme-toggle');
    var label = $('theme-label');
    if (btn) btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    if (label) label.textContent = theme === 'dark' ? 'Light' : 'Dark';
  }

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { saved = null; }
    if (saved !== 'light' && saved !== 'dark') {
      saved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    applyTheme(saved);
    var btn = $('theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode */ }
        redrawWaveform();
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Tabs (hash routed)                                                  */
  /* ------------------------------------------------------------------ */

  var TAB_NAMES = ['image', 'img2pdf', 'pdf', 'audio'];

  function showTab(name, updateHash) {
    if (TAB_NAMES.indexOf(name) === -1) name = 'image';
    TAB_NAMES.forEach(function (n) {
      var tab = $('tab-' + n);
      var panel = $('panel-' + n);
      var active = n === name;
      if (tab) {
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      }
      if (panel) panel.hidden = !active;
    });
    if (updateHash) {
      try { history.replaceState(null, '', '#' + name); } catch (e) { location.hash = name; }
    }
    if (name === 'audio') requestAnimationFrame(redrawWaveform);
    if (name === 'image') requestAnimationFrame(drawImagePreviewIfNeeded);
  }

  function initTabs() {
    TAB_NAMES.forEach(function (n) {
      var tab = $('tab-' + n);
      if (!tab) return;
      tab.addEventListener('click', function () { showTab(n, true); });
      tab.addEventListener('keydown', function (event) {
        var i = TAB_NAMES.indexOf(n);
        var next = null;
        if (event.key === 'ArrowRight') next = TAB_NAMES[(i + 1) % TAB_NAMES.length];
        if (event.key === 'ArrowLeft') next = TAB_NAMES[(i - 1 + TAB_NAMES.length) % TAB_NAMES.length];
        if (event.key === 'Home') next = TAB_NAMES[0];
        if (event.key === 'End') next = TAB_NAMES[TAB_NAMES.length - 1];
        if (next) {
          event.preventDefault();
          showTab(next, true);
          var el = $('tab-' + next);
          if (el) el.focus();
        }
      });
    });

    var initial = (location.hash || '').replace('#', '');
    showTab(TAB_NAMES.indexOf(initial) !== -1 ? initial : 'image', false);
    window.addEventListener('hashchange', function () {
      var name = (location.hash || '').replace('#', '');
      showTab(TAB_NAMES.indexOf(name) !== -1 ? name : 'image', false);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Dropzone wiring                                                     */
  /* ------------------------------------------------------------------ */

  function wireDropzone(zone, input, onFiles) {
    if (!zone || !input) return;

    zone.addEventListener('click', function (event) {
      if (event.target === input) return;
      input.click();
    });
    zone.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', function () {
      var files = input.files ? Array.prototype.slice.call(input.files) : [];
      if (files.length) onFiles(files);
      input.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      zone.addEventListener(type, function (event) {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'dragend', 'dragleave'].forEach(function (type) {
      zone.addEventListener(type, function (event) {
        event.preventDefault();
        if (type === 'dragleave' && zone.contains(event.relatedTarget)) return;
        zone.classList.remove('is-dragover');
      });
    });
    zone.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove('is-dragover');
      var dt = event.dataTransfer;
      if (!dt || !dt.files || !dt.files.length) return;
      onFiles(Array.prototype.slice.call(dt.files));
    });
  }

  // Stop the browser from navigating away when a file is dropped outside a zone.
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) { e.preventDefault(); });

  /* ================================================================== */
  /* TOOL 1 — Image converter & compressor                              */
  /* ================================================================== */

  var imgState = { file: null, el: null, url: null, width: 0, height: 0, resultUrl: null, resultBlob: null };

  var IMG_FORMATS = {
    jpeg: { ext: 'jpg', mime: 'image/jpeg', label: 'JPEG' },
    png: { ext: 'png', mime: 'image/png', label: 'PNG' },
    webp: { ext: 'webp', mime: 'image/webp', label: 'WebP' },
    bmp: { ext: 'bmp', mime: 'image/bmp', label: 'BMP' }
  };

  var webpSupported = (function () {
    try {
      var c = document.createElement('canvas');
      c.width = c.height = 1;
      return c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
    } catch (e) { return false; }
  })();

  function loadImageElement(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () { resolve({ image: image, url: url }); };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('This file could not be opened as an image. It may be corrupt, or a format the browser cannot decode (HEIC from an iPhone, for example).'));
      };
      image.src = url;
    });
  }

  function imgSyncQuality() {
    var format = $('img-format').value;
    var usesQuality = format === 'jpeg' || format === 'webp';
    var quality = $('img-quality');
    var hint = $('img-quality-hint');
    quality.disabled = !usesQuality;
    if (hint) {
      hint.textContent = usesQuality
        ? 'Quality applies to ' + IMG_FORMATS[format].label + '. Lower means a smaller file and more visible artifacts.'
        : IMG_FORMATS[format].label + ' is lossless in this tool — the quality slider does nothing.';
    }
    $('img-quality-val').textContent = quality.value + '%';
  }

  function imgSyncResize() {
    var on = $('img-resize').checked;
    $('img-maxw').disabled = !on;
  }

  function drawImagePreviewIfNeeded() {
    var img = $('img-preview');
    if (img && !img.hidden && img.src) img.style.opacity = '1';
  }

  function imgReset() {
    if (imgState.url) URL.revokeObjectURL(imgState.url);
    if (imgState.resultUrl) URL.revokeObjectURL(imgState.resultUrl);
    imgState = { file: null, el: null, url: null, width: 0, height: 0, resultUrl: null, resultBlob: null };
    $('img-file').hidden = true;
    $('img-convert').disabled = true;
    $('img-empty').hidden = false;
    $('img-result').hidden = true;
    $('img-preview').removeAttribute('src');
    $('img-download').removeAttribute('href');
    showError($('img-error'), '');
    setStatus($('img-status'), '');
    setStatus($('img-quality-val'), $('img-quality').value + '%');
  }

  function imgLoad(files) {
    var file = files[0];
    if (!file) return;
    var looksImage = /^image\/(png|jpeg|pjpeg|webp|bmp|x-ms-bmp)$/i.test(file.type) || /\.(png|jpe?g|webp|bmp)$/i.test(file.name);
    if (!looksImage) {
      showError($('img-error'), 'That is not an image this tool can open. Choose a PNG, JPEG, WebP or BMP file — a HEIC photo or a PDF needs to be converted elsewhere first.');
      return;
    }
    if (imgState.url) URL.revokeObjectURL(imgState.url);
    showError($('img-error'), '');
    setStatus($('img-status'), 'Reading…');

    loadImageElement(file).then(function (loaded) {
      imgState.file = file;
      imgState.el = loaded.image;
      imgState.url = loaded.url;
      imgState.width = loaded.image.naturalWidth;
      imgState.height = loaded.image.naturalHeight;

      $('img-file-name').textContent = file.name;
      $('img-file-meta').textContent = imgState.width + ' × ' + imgState.height + ' px · ' + fmtBytes(file.size);
      $('img-file').hidden = false;
      $('img-convert').disabled = false;
      setStatus($('img-status'), 'Ready.');
    }).catch(function (err) {
      setStatus($('img-status'), '');
      showError($('img-error'), fail(err));
    });
  }

  function encodeBMP(imageData, width, height) {
    var rowSize = Math.floor((24 * width + 31) / 32) * 4;
    var dataSize = rowSize * height;
    var buffer = new ArrayBuffer(54 + dataSize);
    var view = new DataView(buffer);
    var bytes = new Uint8Array(buffer);

    bytes[0] = 0x42; bytes[1] = 0x4D;                 // "BM"
    view.setUint32(2, 54 + dataSize, true);
    view.setUint32(10, 54, true);                     // pixel data offset
    view.setUint32(14, 40, true);                     // BITMAPINFOHEADER
    view.setInt32(18, width, true);
    view.setInt32(22, height, true);
    view.setUint16(26, 1, true);                      // planes
    view.setUint16(28, 24, true);                     // bits per pixel
    view.setUint32(30, 0, true);                      // BI_RGB
    view.setUint32(34, dataSize, true);
    view.setInt32(38, 2835, true);                    // 72 DPI
    view.setInt32(42, 2835, true);

    var src = imageData.data;
    for (var y = 0; y < height; y++) {
      var srcRow = (height - 1 - y) * width * 4;      // BMP rows run bottom-up
      var out = 54 + y * rowSize;
      for (var x = 0; x < width; x++) {
        var i = srcRow + x * 4;
        bytes[out++] = src[i + 2];
        bytes[out++] = src[i + 1];
        bytes[out++] = src[i];
      }
    }
    return new Blob([buffer], { type: 'image/bmp' });
  }

  function canvasToBlobSafe(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('The browser refused to encode that format. Try PNG instead.'));
        }, mime, quality);
      } else {
        try {
          var dataUrl = canvas.toDataURL(mime, quality);
          var parts = dataUrl.split(',');
          var bin = atob(parts[1]);
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: mime }));
        } catch (e) { reject(e); }
      }
    });
  }

  function imgConvert() {
    if (!imgState.file || !imgState.el) return;
    var formatKey = $('img-format').value;
    var format = IMG_FORMATS[formatKey];
    if (!format) return;
    if (formatKey === 'webp' && !webpSupported) {
      showError($('img-error'), 'This browser cannot encode WebP. Choose JPEG or PNG instead.');
      return;
    }

    var targetW = imgState.width;
    var targetH = imgState.height;
    if ($('img-resize').checked) {
      var maxW = clamp(parseInt($('img-maxw').value, 10) || 1600, 16, 20000);
      if (targetW > maxW) {
        var ratio = maxW / targetW;
        targetW = Math.max(1, Math.round(targetW * ratio));
        targetH = Math.max(1, Math.round(targetH * ratio));
      }
    }

    var canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d');
    if (formatKey === 'jpeg' || formatKey === 'bmp') {
      ctx.fillStyle = '#ffffff';                       // no alpha in these formats
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgState.el, 0, 0, targetW, targetH);

    var quality = clamp(parseInt($('img-quality').value, 10) / 100, 0.1, 1);
    setStatus($('img-status'), 'Converting…');
    $('img-convert').disabled = true;

    var work;
    if (formatKey === 'bmp') {
      work = Promise.resolve(encodeBMP(ctx.getImageData(0, 0, targetW, targetH), targetW, targetH));
    } else {
      work = canvasToBlobSafe(canvas, format.mime, quality);
    }

    work.then(function (blob) {
      if (imgState.resultUrl) URL.revokeObjectURL(imgState.resultUrl);
      imgState.resultUrl = URL.createObjectURL(blob);
      imgState.resultBlob = blob;

      var originalSize = imgState.file.size;
      var diff = blob.size - originalSize;
      var pct = originalSize > 0 ? (diff / originalSize) * 100 : 0;

      $('img-before-size').textContent = fmtBytes(originalSize);
      $('img-before-meta').textContent = imgState.width + ' × ' + imgState.height + ' · ' + (extOf(imgState.file.name) || 'image').toUpperCase();
      $('img-after-size').textContent = fmtBytes(blob.size);
      $('img-after-meta').textContent = targetW + ' × ' + targetH + ' · ' + format.label;
      $('img-diff').textContent = (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmtBytes(Math.abs(diff));
      $('img-diff-sub').textContent = pct === 0 ? 'same size' : (pct < 0 ? Math.abs(pct).toFixed(1) + '% smaller' : pct.toFixed(1) + '% larger');

      var preview = $('img-preview');
      preview.src = imgState.resultUrl;
      preview.alt = 'Converted ' + format.label + ' preview, ' + targetW + ' by ' + targetH + ' pixels';

      var filename = baseName(imgState.file.name) + '.' + format.ext;
      var link = $('img-download');
      link.href = imgState.resultUrl;
      link.download = filename;
      link.textContent = 'Download ' + filename + ' (' + fmtBytes(blob.size) + ')';

      var noteBits = [];
      if (targetW !== imgState.width) noteBits.push('Resized from ' + imgState.width + ' × ' + imgState.height + ' to ' + targetW + ' × ' + targetH + '.');
      if (formatKey === 'jpeg' && /png|webp/i.test(extOf(imgState.file.name))) noteBits.push('Transparent areas became white, because JPEG has no transparency.');
      if (formatKey === 'bmp') noteBits.push('BMP is uncompressed — this file is meant for old software, not for email.');
      if (diff > 0) noteBits.push('The new file is larger than the source; that is normal when moving to a lossless or uncompressed format such as PNG or BMP.');
      $('img-result-note').textContent = noteBits.join(' ');

      $('img-empty').hidden = true;
      $('img-result').hidden = false;
      $('img-convert').disabled = false;
      setStatus($('img-status'), 'Done.');
    }).catch(function (err) {
      $('img-convert').disabled = false;
      setStatus($('img-status'), '');
      showError($('img-error'), fail(err));
    });
  }

  function initImageTool() {
    if (!$('img-drop')) return;

    if (!webpSupported) {
      var opt = document.querySelector('#img-format option[value="webp"]');
      if (opt) { opt.disabled = true; opt.textContent = 'WebP — not supported by this browser'; }
    }

    wireDropzone($('img-drop'), $('img-input'), imgLoad);
    $('img-format').addEventListener('change', imgSyncQuality);
    $('img-quality').addEventListener('input', function () {
      $('img-quality-val').textContent = this.value + '%';
    });
    $('img-resize').addEventListener('change', imgSyncResize);
    $('img-convert').addEventListener('click', imgConvert);
    $('img-reset').addEventListener('click', imgReset);

    imgSyncQuality();
    imgSyncResize();
  }

  /* ================================================================== */
  /* Shared PDF helpers                                                  */
  /* ================================================================== */

  function pdfLibReady() {
    return typeof window.PDFLib !== 'undefined' && window.PDFLib && window.PDFLib.PDFDocument;
  }

  function pdfjsReady() {
    return typeof window.pdfjsLib !== 'undefined' && window.pdfjsLib && window.pdfjsLib.getDocument;
  }

  function initPdfjsWorker() {
    if (!pdfjsReady()) return;
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    } catch (e) { /* worker path failed; pdf.js falls back below */ }
  }

  function loadPdfJsDocument(arrayBuffer) {
    var copy = new Uint8Array(arrayBuffer.slice(0));
    return window.pdfjsLib.getDocument({ data: copy, isEvalSupported: false }).promise;
  }

  function renderPdfPageToCanvas(page, scale) {
    var viewport = page.getViewport({ scale: scale });
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
      return canvas;
    });
  }

  function friendlyPdfError(err) {
    var msg = (err && err.message) || String(err);
    if (/encrypt/i.test(msg)) {
      return 'This PDF is encrypted or password-protected, so it cannot be opened here. Remove the protection in your PDF reader (usually “Print to PDF” works) and try again.';
    }
    if (/Invalid PDF|not a PDF|structure/i.test(msg)) {
      return 'That file does not look like a valid PDF. It may be corrupted, or a different file type with a .pdf name.';
    }
    return msg;
  }

  function makeZip(files) {
    var encoder = new TextEncoder();
    var table = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
      return t;
    })();

    function crc32(bytes) {
      var c = 0xFFFFFFFF;
      for (var i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    }

    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    var parts = [];
    var central = [];
    var offset = 0;

    files.forEach(function (entry) {
      var nameBytes = encoder.encode(entry.name);
      var data = entry.data;
      var crc = crc32(data);

      var local = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      parts.push(local, data);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + data.length;
    });

    var centralSize = central.reduce(function (sum, c) { return sum + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
  }

  function setProgress(barEl, textEl, ratio, text) {
    if (barEl) barEl.style.width = Math.round(clamp(ratio, 0, 1) * 100) + '%';
    if (textEl) textEl.textContent = text || '';
  }

  function blobToBytes(blob) {
    return blob.arrayBuffer
      ? blob.arrayBuffer().then(function (ab) { return new Uint8Array(ab); })
      : readArrayBuffer(blob).then(function (ab) { return new Uint8Array(ab); });
  }

  /* ================================================================== */
  /* TOOL 2 — Images ↔ PDF                                              */
  /* ================================================================== */

  var i2pState = { items: [], mode: 'images', pdfFile: null, pdfPages: 0, resultUrl: null, thumbs: [] };

  function i2pRenderList() {
    var list = $('i2p-list');
    list.innerHTML = '';
    i2pState.items.forEach(function (item, index) {
      var li = document.createElement('li');
      li.className = 'list-item';

      var num = document.createElement('span');
      num.className = 'list-num';
      num.textContent = String(index + 1);

      var body = document.createElement('div');
      body.className = 'list-body';
      var name = document.createElement('p');
      name.className = 'list-name';
      name.textContent = item.name;
      var meta = document.createElement('p');
      meta.className = 'list-meta';
      meta.textContent = item.width + ' × ' + item.height + ' px · ' + fmtBytes(item.size);
      body.appendChild(name);
      body.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'list-actions';

      var up = document.createElement('button');
      up.type = 'button';
      up.className = 'icon-btn';
      up.textContent = '↑';
      up.title = 'Move up';
      up.setAttribute('aria-label', 'Move ' + item.name + ' up');
      up.disabled = index === 0;
      up.addEventListener('click', function () {
        var moved = i2pState.items.splice(index, 1)[0];
        i2pState.items.splice(index - 1, 0, moved);
        i2pRenderList();
      });

      var down = document.createElement('button');
      down.type = 'button';
      down.className = 'icon-btn';
      down.textContent = '↓';
      down.title = 'Move down';
      down.setAttribute('aria-label', 'Move ' + item.name + ' down');
      down.disabled = index === i2pState.items.length - 1;
      down.addEventListener('click', function () {
        var moved = i2pState.items.splice(index, 1)[0];
        i2pState.items.splice(index + 1, 0, moved);
        i2pRenderList();
      });

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn is-danger';
      remove.textContent = '✕';
      remove.title = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + item.name);
      remove.addEventListener('click', function () {
        if (item.url) URL.revokeObjectURL(item.url);
        i2pState.items.splice(index, 1);
        i2pRenderList();
      });

      actions.appendChild(up);
      actions.appendChild(down);
      actions.appendChild(remove);

      li.appendChild(num);
      li.appendChild(body);
      li.appendChild(actions);
      list.appendChild(li);
    });

    $('i2p-build').disabled = i2pState.items.length === 0;
  }

  function i2pAddFiles(files) {
    showError($('i2p-error'), '');
    var accepted = 0;
    var tasks = files.map(function (file) {
      var ok = /^image\/(png|jpeg|pjpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
      if (!ok) return null;
      accepted++;
      return loadImageElement(file).then(function (loaded) {
        i2pState.items.push({
          file: file,
          name: file.name,
          size: file.size,
          width: loaded.image.naturalWidth,
          height: loaded.image.naturalHeight,
          url: loaded.url
        });
      }).catch(function () { return null; });
    }).filter(Boolean);

    if (!accepted) {
      showError($('i2p-error'), 'None of those files can be used. Choose PNG, JPEG or WebP images — HEIC photos and PDFs are not supported here.');
      return;
    }

    Promise.all(tasks).then(function () {
      i2pRenderList();
      setStatus($('i2p-status'), i2pState.items.length + ' image' + (i2pState.items.length === 1 ? '' : 's') + ' ready.');
      setTimeout(function () { setStatus($('i2p-status'), ''); }, 3000);
    });
  }

  function i2pShowResult(opts) {
    $('i2p-empty').hidden = true;
    $('i2p-result').hidden = false;
    $('i2p-size').textContent = fmtBytes(opts.size);
    $('i2p-kind').textContent = opts.kind || '';
    $('i2p-pages').textContent = String(opts.pages);
    $('i2p-pages-sub').textContent = opts.pagesSub || '';
    $('i2p-time').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    $('i2p-note').textContent = opts.note || '';
    $('p2i-thumbs').innerHTML = '';
    $('i2p-download').hidden = !opts.pdfUrl;
    $('p2i-zip').hidden = !opts.zipUrl;
    if (opts.pdfUrl) {
      $('i2p-download').href = opts.pdfUrl;
      $('i2p-download').download = opts.pdfName || 'output.pdf';
      $('i2p-download').textContent = 'Download ' + (opts.pdfName || 'PDF');
    }
    if (opts.zipUrl) {
      $('p2i-zip').href = opts.zipUrl;
      $('p2i-zip').download = opts.zipName || 'pages.zip';
      $('p2i-zip').textContent = 'Download all ' + opts.pages + ' as ZIP (' + fmtBytes(opts.zipSize) + ')';
    }
  }

  function i2pClearPdfUrl() {
    if (i2pState.resultUrl) { URL.revokeObjectURL(i2pState.resultUrl); i2pState.resultUrl = null; }
  }

  function i2pBuildPdf() {
    if (!pdfLibReady()) {
      showError($('i2p-error'), 'The PDF library did not load. Reload the page; if it still fails, your network may be blocking the file.');
      return;
    }
    if (!i2pState.items.length) return;

    var button = $('i2p-build');
    setBusy(button, true, 'Building…');
    setStatus($('i2p-status'), '');
    showError($('i2p-error'), '');

    var pageSize = $('i2p-pagesize').value;
    var margin = parseFloat($('i2p-margin').value) || 0;
    var A4 = { w: 595.28, h: 841.89 };
    var items = i2pState.items.slice();

    window.PDFLib.PDFDocument.create().then(function (doc) {
      var chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          var name = item.name;
          var type = item.file.type || '';
          if (/^image\/jpe?g$/i.test(type) || /\.jpe?g$/i.test(name)) {
            return readArrayBuffer(item.file).then(function (ab) {
              return doc.embedJpg(new Uint8Array(ab));
            });
          }
          if (/^image\/png$/i.test(type) || /\.png$/i.test(name)) {
            return readArrayBuffer(item.file).then(function (ab) {
              return doc.embedPng(new Uint8Array(ab));
            });
          }
          // WebP and anything else: re-encode to PNG through a canvas first.
          return loadImageElement(item.file).then(function (loaded) {
            var canvas = document.createElement('canvas');
            canvas.width = loaded.image.naturalWidth;
            canvas.height = loaded.image.naturalHeight;
            canvas.getContext('2d').drawImage(loaded.image, 0, 0);
            return canvasToBlobSafe(canvas, 'image/png').then(function (pngBlob) {
              URL.revokeObjectURL(loaded.url);
              return blobToBytes(pngBlob);
            }).then(function (bytes) {
              return doc.embedPng(bytes);
            });
          });
        }).then(function (image) {
          var pageW, pageH, drawW, drawH, x, y;
          if (pageSize === 'original') {
            pageW = image.width;
            pageH = image.height;
            drawW = image.width;
            drawH = image.height;
            x = 0; y = 0;
          } else {
            pageW = A4.w;
            pageH = A4.h;
            var availW = pageW - margin * 2;
            var availH = pageH - margin * 2;
            var scale = Math.min(availW / image.width, availH / image.height, 1);
            drawW = image.width * scale;
            drawH = image.height * scale;
            x = (pageW - drawW) / 2;
            y = (pageH - drawH) / 2;
          }
          var page = doc.addPage([pageW, pageH]);
          page.drawImage(image, { x: x, y: y, width: drawW, height: drawH });
        });
      });
      return chain.then(function () { return doc.save(); });
    }).then(function (bytes) {
      var blob = new Blob([bytes], { type: 'application/pdf' });
      i2pClearPdfUrl();
      i2pState.resultUrl = URL.createObjectURL(blob);
      var margins = { 0: 'no margin', 18: '6 mm margin', 36: '13 mm margin' };
      i2pShowResult({
        size: blob.size,
        kind: 'PDF · ' + (pageSize === 'original' ? 'image-sized pages' : 'A4 · ' + (margins[margin] || '')),
        pages: items.length,
        pagesSub: items.length === 1 ? 'one image' : 'one image per page',
        pdfUrl: i2pState.resultUrl,
        pdfName: 'images-' + new Date().toISOString().slice(0, 10) + '.pdf',
        note: pageSize === 'original'
          ? 'Each page is exactly the pixel size of its image, so there is no paper around the picture. Printers may add their own margin.'
          : 'Each image is centred on its own A4 page and never enlarged beyond its own resolution.'
      });
      setBusy(button, false);
      setStatus($('i2p-status'), 'PDF ready.');
    }).catch(function (err) {
      setBusy(button, false);
      setStatus($('i2p-status'), '');
      showError($('i2p-error'), 'The PDF could not be built. ' + friendlyPdfError(err));
    });
  }

  function i2pSetMode(mode) {
    i2pState.mode = mode;
    $('i2p-mode-images').setAttribute('aria-pressed', mode === 'images' ? 'true' : 'false');
    $('i2p-mode-pdf').setAttribute('aria-pressed', mode === 'pdf' ? 'true' : 'false');
    $('i2p-images').hidden = mode !== 'images';
    $('i2p-pdf').hidden = mode !== 'pdf';
  }

  function p2iLoad(files) {
    var file = files[0];
    if (!file) return;
    if (!pdfjsReady()) {
      showError($('p2i-error'), 'The PDF rendering library did not load. Reload the page and try again.');
      return;
    }
    showError($('p2i-error'), '');
    setStatus($('p2i-status'), 'Reading…');

    readArrayBuffer(file).then(function (ab) {
      return loadPdfJsDocument(ab);
    }).then(function (doc) {
      i2pState.pdfFile = file;
      i2pState.pdfPages = doc.numPages;
      $('p2i-file-name').textContent = file.name;
      $('p2i-file-meta').textContent = doc.numPages + ' page' + (doc.numPages === 1 ? '' : 's') + ' · ' + fmtBytes(file.size);
      $('p2i-file').hidden = false;
      $('p2i-run').disabled = false;
      setStatus($('p2i-status'), 'Ready.');
    }).catch(function (err) {
      setStatus($('p2i-status'), '');
      showError($('p2i-error'), friendlyPdfError(err));
    });
  }

  function p2iRun() {
    if (!i2pState.pdfFile) return;
    var button = $('p2i-run');
    var format = $('p2i-format').value;
    var scale = parseFloat($('p2i-scale').value) || 1.5;
    var mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    var ext = format === 'jpeg' ? 'jpg' : 'png';
    var base = baseName(i2pState.pdfFile.name);

    setBusy(button, true, 'Rendering…');
    showError($('p2i-error'), '');
    $('p2i-progress').hidden = false;
    $('p2i-progress-text').hidden = false;
    setProgress($('p2i-progress-bar'), $('p2i-progress-text'), 0, 'Opening the PDF…');

    var results = [];
    var docRef = null;
    var fileToRead = i2pState.pdfFile;

    readArrayBuffer(fileToRead).then(function (ab) {
      return loadPdfJsDocument(ab);
    }).then(function (doc) {
      docRef = doc;
      var chain = Promise.resolve();
      for (var i = 1; i <= doc.numPages; i++) {
        (function (pageNumber) {
          chain = chain.then(function () {
            setProgress($('p2i-progress-bar'), $('p2i-progress-text'),
              (pageNumber - 1) / doc.numPages, 'Rendering page ' + pageNumber + ' of ' + doc.numPages + '…');
            return doc.getPage(pageNumber).then(function (page) {
              return renderPdfPageToCanvas(page, scale);
            }).then(function (canvas) {
              return canvasToBlobSafe(canvas, mime, 0.92).then(function (blob) {
                results.push({
                  name: base + '-page-' + (pageNumber < 10 ? '0' : '') + pageNumber + '.' + ext,
                  blob: blob,
                  url: URL.createObjectURL(blob),
                  width: canvas.width,
                  height: canvas.height,
                  page: pageNumber
                });
              });
            });
          });
        })(i);
      }
      return chain;
    }).then(function () {
      setProgress($('p2i-progress-bar'), $('p2i-progress-text'), 1, 'Packaging…');
      return Promise.all(results.map(function (r) { return blobToBytes(r.blob).then(function (bytes) { return { name: r.name, data: bytes }; }); }));
    }).then(function (zipEntries) {
      var zipBlob = makeZip(zipEntries);
      var zipUrl = URL.createObjectURL(zipBlob);
      var total = results.reduce(function (sum, r) { return sum + r.blob.size; }, 0);

      i2pShowResult({
        size: total,
        kind: format === 'jpeg' ? 'JPG pages' : 'PNG pages',
        pages: results.length,
        pagesSub: '@ ' + scale + '× · ' + results[0].width + ' × ' + results[0].height + ' px',
        zipUrl: zipUrl,
        zipName: base + '-pages.zip',
        zipSize: zipBlob.size,
        note: 'Each page is a separate file inside the ZIP. The single-page downloads are below; nothing was uploaded to produce them.'
      });

      var grid = $('p2i-thumbs');
      grid.innerHTML = '';
      results.forEach(function (r) {
        var card = document.createElement('div');
        card.className = 'thumb-card';

        var img = document.createElement('img');
        img.className = 'thumb-img';
        img.src = r.url;
        img.alt = 'Page ' + r.page + ' preview';

        var meta = document.createElement('p');
        meta.className = 'thumb-meta';
        var left = document.createElement('strong');
        left.textContent = 'Page ' + r.page;
        var right = document.createElement('span');
        right.textContent = fmtBytes(r.blob.size);
        meta.appendChild(left);
        meta.appendChild(right);

        var link = document.createElement('a');
        link.className = 'thumb-dl';
        link.href = r.url;
        link.download = r.name;
        link.textContent = 'Download';

        card.appendChild(img);
        card.appendChild(meta);
        card.appendChild(link);
        grid.appendChild(card);
      });

      i2pState.thumbs = results;
      $('p2i-progress').hidden = true;
      $('p2i-progress-text').hidden = true;
      setBusy(button, false);
      setStatus($('p2i-status'), 'Extracted ' + results.length + ' page' + (results.length === 1 ? '' : 's') + '.');
    }).catch(function (err) {
      $('p2i-progress').hidden = true;
      $('p2i-progress-text').hidden = true;
      setBusy(button, false);
      setStatus($('p2i-status'), '');
      showError($('p2i-error'), 'The pages could not be rendered. ' + friendlyPdfError(err));
    });
  }

  function initImg2PdfTool() {
    if (!$('i2p-drop')) return;

    if (!pdfLibReady()) {
      showError($('i2p-error'), 'The PDF library did not load, so PDF building is unavailable until the page is reloaded.');
    }

    $('i2p-mode-images').addEventListener('click', function () { i2pSetMode('images'); });
    $('i2p-mode-pdf').addEventListener('click', function () { i2pSetMode('pdf'); });

    wireDropzone($('i2p-drop'), $('i2p-input'), i2pAddFiles);
    wireDropzone($('p2i-drop'), $('p2i-input'), p2iLoad);

    $('i2p-build').addEventListener('click', i2pBuildPdf);
    $('i2p-clear').addEventListener('click', function () {
      i2pState.items.forEach(function (item) { if (item.url) URL.revokeObjectURL(item.url); });
      i2pState.items = [];
      i2pRenderList();
      showError($('i2p-error'), '');
      setStatus($('i2p-status'), '');
    });
    $('p2i-run').addEventListener('click', p2iRun);

    $('i2p-pagesize').addEventListener('change', function () {
      $('i2p-margin').disabled = this.value === 'original';
    });
  }

  /* ================================================================== */
  /* TOOL 3 — PDF merge & split                                         */
  /* ================================================================== */

  var pdfState = { merge: [], splitFile: null, splitPages: 0, resultUrl: null };

  function pdfRenderMergeList() {
    var list = $('merge-list');
    list.innerHTML = '';
    pdfState.merge.forEach(function (item, index) {
      var li = document.createElement('li');
      li.className = 'list-item';

      var num = document.createElement('span');
      num.className = 'list-num';
      num.textContent = String(index + 1);

      var body = document.createElement('div');
      body.className = 'list-body';
      var name = document.createElement('p');
      name.className = 'list-name';
      name.textContent = item.name;
      var meta = document.createElement('p');
      meta.className = 'list-meta';
      meta.textContent = (item.pages ? item.pages + ' page' + (item.pages === 1 ? '' : 's') + ' · ' : '') + fmtBytes(item.size);
      body.appendChild(name);
      body.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'list-actions';

      var up = document.createElement('button');
      up.type = 'button';
      up.className = 'icon-btn';
      up.textContent = '↑';
      up.setAttribute('aria-label', 'Move ' + item.name + ' up');
      up.disabled = index === 0;
      up.addEventListener('click', function () {
        var moved = pdfState.merge.splice(index, 1)[0];
        pdfState.merge.splice(index - 1, 0, moved);
        pdfRenderMergeList();
      });

      var down = document.createElement('button');
      down.type = 'button';
      down.className = 'icon-btn';
      down.textContent = '↓';
      down.setAttribute('aria-label', 'Move ' + item.name + ' down');
      down.disabled = index === pdfState.merge.length - 1;
      down.addEventListener('click', function () {
        var moved = pdfState.merge.splice(index, 1)[0];
        pdfState.merge.splice(index + 1, 0, moved);
        pdfRenderMergeList();
      });

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn is-danger';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', 'Remove ' + item.name);
      remove.addEventListener('click', function () {
        pdfState.merge.splice(index, 1);
        pdfRenderMergeList();
      });

      actions.appendChild(up);
      actions.appendChild(down);
      actions.appendChild(remove);

      li.appendChild(num);
      li.appendChild(body);
      li.appendChild(actions);
      list.appendChild(li);
    });

    $('merge-run').disabled = pdfState.merge.length === 0;
  }

  function pdfCountPages(file) {
    if (!pdfLibReady()) return Promise.resolve(0);
    return readArrayBuffer(file).then(function (ab) {
      return window.PDFLib.PDFDocument.load(new Uint8Array(ab), { ignoreEncryption: true, updateMetadata: false });
    }).then(function (doc) { return doc.getPageCount(); }).catch(function () { return 0; });
  }

  function pdfAddMergeFiles(files) {
    showError($('merge-error'), '');
    if (!pdfLibReady()) {
      showError($('merge-error'), 'The PDF library did not load, so merging is unavailable until the page is reloaded.');
      return;
    }
    var pdfs = files.filter(function (f) {
      return f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    });

    if (!pdfs.length) {
      showError($('merge-error'), 'Only PDF files can be merged here. Choose files that end in .pdf.');
      return;
    }
    if (pdfs.length < files.length) {
      showNote($('merge-error'), (files.length - pdfs.length) + ' file(s) were skipped because they are not PDFs.', 'warn');
    }

    Promise.all(pdfs.map(function (file) {
      return pdfCountPages(file).then(function (pages) {
        pdfState.merge.push({ file: file, name: file.name, size: file.size, pages: pages });
      });
    })).then(function () {
      pdfRenderMergeList();
      setStatus($('merge-status'), pdfState.merge.length + ' file' + (pdfState.merge.length === 1 ? '' : 's') + ' in the list.');
      setTimeout(function () { setStatus($('merge-status'), ''); }, 3000);
    });
  }

  function pdfShowResult(opts) {
    $('pdf-empty').hidden = true;
    $('pdf-result').hidden = false;
    $('pdf-size').textContent = fmtBytes(opts.size);
    $('pdf-kind').textContent = opts.kind;
    $('pdf-pages').textContent = String(opts.pages);
    $('pdf-pages-sub').textContent = opts.pagesSub || '';
    $('pdf-source-count').textContent = opts.sourceCount;
    $('pdf-source-sub').textContent = opts.sourceSub || '';
    $('pdf-download').href = opts.url;
    $('pdf-download').download = opts.name;
    $('pdf-download').textContent = 'Download ' + opts.name;
    $('pdf-result-note').textContent = opts.note || '';

    // Render the first page as a quick visual proof of what was produced.
    var wrap = $('pdf-thumb-wrap');
    var thumb = $('pdf-thumb');
    wrap.hidden = true;
    thumb.removeAttribute('src');
    if (!pdfjsReady()) return;
    var bytesCopy = new Uint8Array(opts.bytes.slice(0));
    loadPdfJsDocument(bytesCopy).then(function (doc) {
      return doc.getPage(1).then(function (page) { return renderPdfPageToCanvas(page, 0.6); });
    }).then(function (canvas) {
      thumb.src = canvas.toDataURL('image/png');
      thumb.alt = 'First page of ' + opts.name;
      wrap.hidden = false;
    }).catch(function () {
      wrap.hidden = true;
    });
  }

  function pdfSetResultUrl(blob) {
    if (pdfState.resultUrl) URL.revokeObjectURL(pdfState.resultUrl);
    pdfState.resultUrl = URL.createObjectURL(blob);
    return pdfState.resultUrl;
  }

  function pdfMergeRun() {
    if (!pdfState.merge.length) return;
    var button = $('merge-run');
    setBusy(button, true, 'Merging…');
    showError($('merge-error'), '');
    setStatus($('merge-status'), '');

    var files = pdfState.merge.slice();
    window.PDFLib.PDFDocument.create().then(function (out) {
      var chain = Promise.resolve();
      files.forEach(function (item) {
        chain = chain.then(function () {
          return readArrayBuffer(item.file).then(function (ab) {
            return window.PDFLib.PDFDocument.load(new Uint8Array(ab), { ignoreEncryption: true, updateMetadata: false });
          }).then(function (doc) {
            return out.copyPages(doc, doc.getPageIndices());
          }).then(function (pages) {
            pages.forEach(function (page) { out.addPage(page); });
          });
        });
      });
      return chain.then(function () { return out.save(); });
    }).then(function (bytes) {
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = pdfSetResultUrl(blob);
      var totalPages = pdfState.merge.reduce(function (sum, i) { return sum + (i.pages || 0); }, 0);
      var name = 'merged-' + files.length + '-files-' + new Date().toISOString().slice(0, 10) + '.pdf';
      pdfShowResult({
        bytes: bytes,
        size: blob.size,
        kind: 'Merged PDF',
        pages: totalPages || '—',
        pagesSub: totalPages ? 'in list order' : '',
        sourceCount: files.length + ' files',
        sourceSub: 'joined in the order shown',
        url: url,
        name: name,
        note: 'Pages are copied unchanged — nothing is re-compressed, so text stays selectable and images keep their original quality.'
      });
      setBusy(button, false);
      setStatus($('merge-status'), 'Merged.');
    }).catch(function (err) {
      setBusy(button, false);
      showError($('merge-error'), 'The files could not be merged. ' + friendlyPdfError(err));
    });
  }

  function parsePageRange(text, pageCount) {
    var cleaned = String(text || '').replace(/\s+/g, '');
    if (!cleaned) throw new Error('Type the pages you want to keep, for example 1-3, 5.');
    var parts = cleaned.split(',');
    var pages = [];
    var seen = {};

    parts.forEach(function (part) {
      if (!part) return;
      var match = /^(\d+)(?:-(\d+))?$/.exec(part);
      if (!match) throw new Error('“' + part + '” is not a page number or a range. Use numbers like 2 or 1-3, separated by commas.');
      var from = parseInt(match[1], 10);
      var to = match[2] ? parseInt(match[2], 10) : from;
      if (from < 1 || to < 1) throw new Error('Page numbers start at 1.');
      if (from > to) throw new Error('“' + part + '” runs backwards — write the smaller page first.');
      if (to > pageCount) throw new Error('The file has ' + pageCount + ' page' + (pageCount === 1 ? '' : 's') + ', so page ' + to + ' does not exist.');
      for (var p = from; p <= to; p++) {
        if (!seen[p]) { seen[p] = true; pages.push(p); }
      }
    });

    if (!pages.length) throw new Error('No pages were selected.');
    return pages;
  }

  function splitLoad(files) {
    var file = files[0];
    if (!file) return;
    if (!pdfLibReady()) {
      showError($('split-error'), 'The PDF library did not load, so splitting is unavailable until the page is reloaded.');
      return;
    }
    if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
      showError($('split-error'), 'That is not a PDF. Choose a file that ends in .pdf.');
      return;
    }
    showError($('split-error'), '');
    setStatus($('split-status'), 'Reading…');

    pdfCountPages(file).then(function (pages) {
      if (!pages) {
        showError($('split-error'), 'This PDF could not be opened. It may be encrypted or damaged.');
        setStatus($('split-status'), '');
        return;
      }
      pdfState.splitFile = file;
      pdfState.splitPages = pages;
      $('split-file-name').textContent = file.name;
      $('split-file-meta').textContent = pages + ' page' + (pages === 1 ? '' : 's') + ' · ' + fmtBytes(file.size);
      $('split-file').hidden = false;
      $('split-range-hint').textContent = '1–' + pages;
      $('split-run').disabled = false;
      if (!$('split-range').value.trim() || /^1-2$/.test($('split-range').value.trim())) {
        $('split-range').value = pages > 1 ? '1-' + pages : '1';
      }
      setStatus($('split-status'), 'Ready.');
    });
  }

  function splitRun() {
    if (!pdfState.splitFile) return;
    var pages;
    try {
      pages = parsePageRange($('split-range').value, pdfState.splitPages);
    } catch (err) {
      showError($('split-error'), err.message);
      return;
    }
    showError($('split-error'), '');
    var button = $('split-run');
    setBusy(button, true, 'Extracting…');

    var file = pdfState.splitFile;
    readArrayBuffer(file).then(function (ab) {
      return window.PDFLib.PDFDocument.load(new Uint8Array(ab), { ignoreEncryption: true, updateMetadata: false });
    }).then(function (source) {
      return window.PDFLib.PDFDocument.create().then(function (out) {
        return out.copyPages(source, pages.map(function (p) { return p - 1; })).then(function (copied) {
          copied.forEach(function (page) { out.addPage(page); });
          return out.save();
        });
      });
    }).then(function (bytes) {
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = pdfSetResultUrl(blob);
      var name = baseName(file.name) + '-pages-' + pages.join('_').replace(/_/g, '-') + '.pdf';
      if (name.length > 90) name = baseName(file.name).slice(0, 40) + '-selection.pdf';
      pdfShowResult({
        bytes: bytes,
        size: blob.size,
        kind: 'Extracted PDF',
        pages: pages.length,
        pagesSub: 'from ' + pdfState.splitPages + ' pages',
        sourceCount: '1 file',
        sourceSub: file.name,
        url: url,
        name: name,
        note: 'Kept pages ' + pages.join(', ') + ' in the order you typed them. The original file on your device is untouched.'
      });
      setBusy(button, false);
      setStatus($('split-status'), 'Extracted.');
    }).catch(function (err) {
      setBusy(button, false);
      showError($('split-error'), 'Those pages could not be extracted. ' + friendlyPdfError(err));
    });
  }

  function initPdfTool() {
    if (!$('merge-drop')) return;

    if (!pdfLibReady()) {
      showError($('merge-error'), 'The PDF library did not load, so these tools are unavailable until the page is reloaded.');
    }

    wireDropzone($('merge-drop'), $('merge-input'), pdfAddMergeFiles);
    wireDropzone($('split-drop'), $('split-input'), splitLoad);

    $('merge-run').addEventListener('click', pdfMergeRun);
    $('merge-clear').addEventListener('click', function () {
      pdfState.merge = [];
      pdfRenderMergeList();
      showError($('merge-error'), '');
    });
    $('split-run').addEventListener('click', splitRun);
    $('split-range').addEventListener('input', function () { showError($('split-error'), ''); });

    $('split-all').addEventListener('click', function () {
      if (!pdfState.splitPages) return;
      $('split-range').value = pdfState.splitPages > 1 ? '1-' + pdfState.splitPages : '1';
    });
    $('split-first').addEventListener('click', function () { $('split-range').value = '1'; });
    $('split-last').addEventListener('click', function () {
      if (!pdfState.splitPages) return;
      $('split-range').value = String(pdfState.splitPages);
    });
  }

  /* ================================================================== */
  /* TOOL 4 — Audio converter & trimmer                                 */
  /* ================================================================== */

  var audioState = {
    file: null,
    buffer: null,
    ctx: null,
    start: 0,
    end: 0,
    playing: false,
    source: null,
    startedAt: 0,
    playOffset: 0,
    raf: 0,
    peaks: null,
    peakMax: 1,
    dragHandle: null,
    resultUrl: null,
    resultBlob: null
  };

  function audioContext() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('This browser does not provide the Web Audio API, which this tool needs. Try a current Chrome, Edge, Safari or Firefox.');
    if (!audioState.ctx || audioState.ctx.state === 'closed') {
      audioState.ctx = new AC();
    }
    return audioState.ctx;
  }

  function computePeaks(buffer, columns) {
    var channels = buffer.numberOfChannels;
    var length = buffer.length;
    var data = [];
    for (var c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
    var step = Math.max(1, Math.floor(length / columns));
    var stride = Math.max(1, Math.floor(step / 800));
    var peaks = new Float32Array(columns * 2);
    var peakMax = 0;

    for (var col = 0; col < columns; col++) {
      var from = col * step;
      var to = Math.min(length, from + step);
      var min = 0;
      var max = 0;
      for (var i = from; i < to; i += stride) {
        var v = 0;
        for (var ch = 0; ch < channels; ch++) v += data[ch][i] || 0;
        v /= channels;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      peaks[col * 2] = min;
      peaks[col * 2 + 1] = max;
      if (-min > peakMax) peakMax = -min;
      if (max > peakMax) peakMax = max;
    }
    return { peaks: peaks, peakMax: peakMax };
  }

  function redrawWaveform() {
    var canvas = $('audio-wave');
    if (!canvas || !audioState.buffer) return;

    var rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var cssW = Math.max(80, rect.width);
    var cssH = Math.max(40, rect.height || 116);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    var styles = getComputedStyle(document.documentElement);
    var accent = styles.getPropertyValue('--accent').trim() || '#0f766e';
    var muted = styles.getPropertyValue('--line-strong').trim() || '#c4bdab';
    var faint = styles.getPropertyValue('--surface-2').trim() || '#f1eee6';
    var ink = styles.getPropertyValue('--ink').trim() || '#1c1b18';

    var mid = cssH / 2;
    // Quiet recordings would look like a flat line, so the drawing is scaled to
    // the file's own peak (never more than 6x, so noise floor stays small).
    var norm = audioState.peakMax > 0.002 ? Math.min(6, 0.96 / audioState.peakMax) : 1;
    var amp = cssH * 0.44 * norm;

    ctx.fillStyle = faint;
    ctx.fillRect(0, 0, cssW, cssH);

    // Selection band
    var dur = audioState.buffer.duration;
    var x0 = (audioState.start / dur) * cssW;
    var x1 = (audioState.end / dur) * cssW;
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.1;
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), cssH);
    ctx.globalAlpha = 1;

    var peaks = audioState.peaks;
    if (peaks) {
      var columns = peaks.length / 2;
      for (var x = 0; x < cssW; x++) {
        var col = Math.min(columns - 1, Math.floor((x / cssW) * columns));
        var lo = peaks[col * 2];
        var hi = peaks[col * 2 + 1];
        var inside = x >= x0 && x <= x1;
        ctx.strokeStyle = inside ? accent : muted;
        ctx.globalAlpha = inside ? 0.95 : 0.55;
        ctx.beginPath();
        var yTop = mid - hi * amp;
        var yBottom = mid - lo * amp;
        if (yBottom - yTop < 1) { yBottom = yTop + 1; }
        ctx.moveTo(x + 0.5, yTop);
        ctx.lineTo(x + 0.5, yBottom);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Handles
    [x0, x1].forEach(function (hx) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, cssH);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(hx, 8, 5, 0, Math.PI * 2);
      ctx.fill();
    });

    // Playhead
    if (audioState.playing) {
      var pos = audioState.playOffset + (audioState.ctx ? audioState.ctx.currentTime - audioState.startedAt : 0);
      pos = clamp(pos, audioState.start, audioState.end);
      var px = (pos / dur) * cssW;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
      ctx.stroke();
    }
  }

  function audioSyncUi() {
    var buffer = audioState.buffer;
    if (!buffer) return;
    var dur = buffer.duration;
    $('audio-start').max = dur.toFixed(2);
    $('audio-end').max = dur.toFixed(2);
    $('audio-start').value = audioState.start.toFixed(2);
    $('audio-end').value = audioState.end.toFixed(2);
    $('audio-selection').textContent = fmtTime(audioState.start) + ' – ' + fmtTime(audioState.end) + ' (' + fmtTime(audioState.end - audioState.start) + ')';
    $('audio-total').textContent = fmtTime(dur);
    $('audio-len').textContent = fmtTime(dur);
    $('audio-rate').textContent = buffer.sampleRate.toLocaleString() + ' Hz';
    $('audio-ch').textContent = buffer.numberOfChannels === 1 ? 'Mono (1)' : buffer.numberOfChannels === 2 ? 'Stereo (2)' : buffer.numberOfChannels + ' channels';
    redrawWaveform();
  }

  function audioStopPlayback() {
    if (audioState.source) {
      try { audioState.source.onended = null; audioState.source.stop(); } catch (e) { /* already stopped */ }
      audioState.source = null;
    }
    if (audioState.raf) { cancelAnimationFrame(audioState.raf); audioState.raf = 0; }
    audioState.playing = false;
    $('audio-play').textContent = '▶ Play selection';
    $('audio-play').disabled = false;
    redrawWaveform();
  }

  function audioPlay() {
    if (!audioState.buffer) return;
    var ctx = audioContext();
    if (ctx.state === 'suspended') ctx.resume();
    audioStopPlayback();

    var startAt = audioState.start;
    var length = audioState.end - audioState.start;
    if (length <= 0.05) {
      showError($('audio-error'), 'The selection is too short to play. Move the end marker to the right.');
      return;
    }

    var source = ctx.createBufferSource();
    source.buffer = audioState.buffer;
    source.connect(ctx.destination);
    source.start(0, startAt, length);

    audioState.source = source;
    audioState.playing = true;
    audioState.startedAt = ctx.currentTime;
    audioState.playOffset = startAt;

    $('audio-play').textContent = '▶ Playing…';
    $('audio-play').disabled = true;

    source.onended = function () {
      if (audioState.source !== source) return;
      audioStopPlayback();
      $('audio-playhead').textContent = fmtTime(audioState.start);
    };

    var tick = function () {
      if (!audioState.playing) return;
      var pos = clamp(audioState.playOffset + (ctx.currentTime - audioState.startedAt), audioState.start, audioState.end);
      $('audio-playhead').textContent = fmtTime(pos);
      redrawWaveform();
      audioState.raf = requestAnimationFrame(tick);
    };
    audioState.raf = requestAnimationFrame(tick);
  }

  function audioDecodeMessage(file, err) {
    var ext = extOf(file.name);
    var isVideo = /^(mp4|m4v|mov|webm)$/.test(ext) || /^video\//i.test(file.type || '');
    var base = 'This browser could not decode the audio in “' + file.name + '”.';
    if (isVideo) {
      return base + ' MP4 files work when their sound is AAC, which covers phones, screen recordings and most downloads. Camera files that use AC-3, E-AC-3, DTS or 5.1 cinema audio are beyond what the browser can open. Play the file in a video app first: if it plays there but not here, export the sound as MP3 or WAV from that app, or run “ffmpeg -i input.mp4 -vn -ac 2 -c:a libmp3lame out.mp3”.';
    }
    if (ext === 'flac' || ext === 'opus') {
      return base + ' FLAC and Opus support varies by browser — Firefox and Chrome usually manage both, Safari often does not. Convert it once with another player, or try another browser.';
    }
    return base + ' The file may use a codec this browser does not support, or it may be damaged. Playing it once in a media player will tell you which.';
  }

  function audioLoad(files) {
    var file = files[0];
    if (!file) return;

    var ext = extOf(file.name);
    var looksAudio = /^audio\//i.test(file.type || '') || /^video\/(mp4|webm|quicktime)/i.test(file.type || '') || /^(mp3|wav|ogg|oga|m4a|aac|flac|opus|webm|mp4|m4v|mov)$/.test(ext);
    if (!looksAudio) {
      showError($('audio-error'), 'That file is not audio or video this tool can open. Choose an MP3, WAV, OGG, M4A, FLAC, WebM or MP4 file — sound from an MP4 or WebM is extracted here.');
      return;
    }

    showError($('audio-error'), '');
    showNote($('audio-note'), '');
    audioStopPlayback();
    if (audioState.resultUrl) { URL.revokeObjectURL(audioState.resultUrl); audioState.resultUrl = null; }
    $('audio-result').hidden = true;
    $('audio-result-empty').hidden = false;
    $('audio-loaded').hidden = true;
    $('audio-convert').disabled = true;
    setStatus($('audio-status'), 'Decoding…');
    $('audio-file').hidden = true;

    readArrayBuffer(file).then(function (ab) {
      var ctx = audioContext();
      return new Promise(function (resolve, reject) {
        var settled = false;
        var done = function (buf) { if (!settled) { settled = true; resolve(buf); } };
        var bad = function (e) { if (!settled) { settled = true; reject(e || new Error('decode failed')); } };
        var maybe = null;
        try {
          maybe = ctx.decodeAudioData(ab, done, bad);
        } catch (e) { bad(e); }
        if (maybe && typeof maybe.then === 'function') maybe.then(done, bad);
      });
    }).then(function (buffer) {
      audioState.file = file;
      audioState.buffer = buffer;
      audioState.start = 0;
      audioState.end = buffer.duration;

      // Peaks at roughly the canvas resolution, computed once per file.
      var columns = 1400;
      var peakInfo = computePeaks(buffer, columns);
      audioState.peaks = peakInfo.peaks;
      audioState.peakMax = peakInfo.peakMax;

      $('audio-file-name').textContent = file.name;
      $('audio-file-meta').textContent = fmtBytes(file.size) + ' · ' + (ext ? ext.toUpperCase() : 'audio');
      $('audio-file').hidden = false;

      var isVideo = /^(mp4|m4v|mov|webm)$/.test(ext) || /^video\//i.test(file.type || '');
      $('audio-src').textContent = isVideo ? 'Audio track of a ' + ext.toUpperCase() + ' video' : (ext ? ext.toUpperCase() + ' file' : 'Audio file');

      $('audio-loaded').hidden = false;
      $('audio-convert').disabled = false;
      setStatus($('audio-status'), 'Ready.');
      audioSyncUi();
      $('audio-playhead').textContent = fmtTime(0);
      requestAnimationFrame(redrawWaveform);
    }).catch(function (err) {
      // A file the browser cannot decode is an expected outcome, not a bug.
      console.warn('Quick File Converter: audio decode failed —', (err && err.message) || err);
      setStatus($('audio-status'), '');
      showError($('audio-error'), audioDecodeMessage(file, err));
      $('audio-file').hidden = true;
      $('audio-loaded').hidden = true;
    });
  }

  function audioUpdateHandleFromPointer(event) {
    var canvas = $('audio-wave');
    var rect = canvas.getBoundingClientRect();
    var ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    var dur = audioState.buffer.duration;
    var time = ratio * dur;

    if (audioState.dragHandle === 'start') {
      audioState.start = clamp(time, 0, Math.max(0, audioState.end - 0.05));
    } else if (audioState.dragHandle === 'end') {
      audioState.end = clamp(time, Math.min(dur, audioState.start + 0.05), dur);
    }
    audioSyncUi();
  }

  function audioInitWaveEvents() {
    var canvas = $('audio-wave');
    if (!canvas) return;

    canvas.addEventListener('pointerdown', function (event) {
      if (!audioState.buffer) return;
      var rect = canvas.getBoundingClientRect();
      var ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      var dur = audioState.buffer.duration;
      var xs = (audioState.start / dur) * rect.width;
      var xe = (audioState.end / dur) * rect.width;
      var px = ratio * rect.width;
      var dStart = Math.abs(px - xs);
      var dEnd = Math.abs(px - xe);

      if (dStart <= 10 && dStart <= dEnd) audioState.dragHandle = 'start';
      else if (dEnd <= 10) audioState.dragHandle = 'end';
      else audioState.dragHandle = px < xs ? 'start' : 'end';

      try { canvas.setPointerCapture(event.pointerId); } catch (e) { /* older browser */ }
      audioStopPlayback();
      audioUpdateHandleFromPointer(event);
      event.preventDefault();
    });

    canvas.addEventListener('pointermove', function (event) {
      if (!audioState.dragHandle) return;
      audioUpdateHandleFromPointer(event);
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
      canvas.addEventListener(type, function () {
        if (!audioState.dragHandle) return;
        audioState.dragHandle = null;
        redrawWaveform();
      });
    });
  }

  function toInt16(f32, start, end) {
    var out = new Int16Array(end - start);
    for (var i = 0; i < out.length; i++) {
      var s = Math.max(-1, Math.min(1, f32[start + i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return out;
  }

  function sliceBuffer(buffer, start, end) {
    var ctx = audioContext();
    var rate = buffer.sampleRate;
    var from = Math.floor(start * rate);
    var to = Math.min(buffer.length, Math.ceil(end * rate));
    if (to - from < 1) to = Math.min(buffer.length, from + 1);
    var out = ctx.createBuffer(buffer.numberOfChannels, to - from, rate);
    for (var c = 0; c < buffer.numberOfChannels; c++) {
      out.getChannelData(c).set(buffer.getChannelData(c).subarray(from, to));
    }
    return out;
  }

  function encodeWav(buffer) {
    var channels = buffer.numberOfChannels;
    var rate = buffer.sampleRate;
    var length = buffer.length;
    var bytesPerSample = 2;
    var blockAlign = channels * bytesPerSample;
    var dataSize = length * blockAlign;
    var arrayBuffer = new ArrayBuffer(44 + dataSize);
    var view = new DataView(arrayBuffer);

    function writeString(offset, text) {
      for (var i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    var offset = 44;
    var data = [];
    for (var c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
    for (var i = 0; i < length; i++) {
      for (var ch = 0; ch < channels; ch++) {
        var s = Math.max(-1, Math.min(1, data[ch][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }

  function encodeMp3(buffer, kbps, onProgress) {
    return new Promise(function (resolve, reject) {
      if (typeof window.lamejs === 'undefined' || !window.lamejs || !window.lamejs.Mp3Encoder) {
        reject(new Error('The MP3 encoder did not load on this page. Reload it, or choose WAV — WAV is built in and always works.'));
        return;
      }
      var channels = Math.min(2, buffer.numberOfChannels);
      var rate = buffer.sampleRate;
      var encoder;
      try {
        encoder = new window.lamejs.Mp3Encoder(channels, rate, kbps);
      } catch (e) {
        reject(new Error('This sample rate (' + rate + ' Hz) cannot be encoded to MP3 here. Choose WAV instead.'));
        return;
      }
      var left = buffer.getChannelData(0);
      var right = channels > 1 ? buffer.getChannelData(1) : null;
      var total = buffer.length;
      var block = 1152 * 16;
      var offset = 0;
      var chunks = [];

      function step() {
        try {
          var end = Math.min(total, offset + block);
          var l16 = toInt16(left, offset, end);
          var encoded;
          if (channels > 1) {
            encoded = encoder.encodeBuffer(l16, toInt16(right, offset, end));
          } else {
            encoded = encoder.encodeBuffer(l16);
          }
          if (encoded && encoded.length > 0) chunks.push(new Int8Array(encoded));
          offset = end;
          if (onProgress) onProgress(offset / total);
          if (offset < total) {
            setTimeout(step, 0);
          } else {
            var tail = encoder.flush();
            if (tail && tail.length > 0) chunks.push(new Int8Array(tail));
            resolve(new Blob(chunks, { type: 'audio/mpeg' }));
          }
        } catch (e) {
          reject(e);
        }
      }
      step();
    });
  }

  function audioConvert() {
    if (!audioState.buffer || !audioState.file) return;

    var start = clamp(Number($('audio-start').value) || 0, 0, audioState.buffer.duration);
    var end = clamp(Number($('audio-end').value) || audioState.buffer.duration, 0, audioState.buffer.duration);
    if (end - start < 0.05) {
      showError($('audio-error'), 'The end has to come after the start, with at least a fraction of a second between them.');
      return;
    }
    audioState.start = start;
    audioState.end = end;
    audioSyncUi();
    showError($('audio-error'), '');

    var choice = $('audio-format').value;
    var isMp3 = choice.indexOf('mp3') === 0;
    var bitrate = isMp3 ? parseInt(choice.split('-')[1], 10) : 0;
    var button = $('audio-convert');
    setBusy(button, true, isMp3 ? 'Encoding MP3…' : 'Writing WAV…');
    $('audio-progress').hidden = false;
    $('audio-progress-text').hidden = false;
    setProgress($('audio-progress-bar'), $('audio-progress-text'), 0, isMp3 ? 'Encoding…' : 'Packing 16-bit samples…');
    setStatus($('audio-status'), '');

    var working;
    try {
      working = sliceBuffer(audioState.buffer, start, end);
    } catch (e) {
      setBusy(button, false);
      showError($('audio-error'), 'The selection could not be cut: ' + fail(e));
      return;
    }

    var job;
    if (isMp3) {
      job = encodeMp3(working, bitrate, function (ratio) {
        setProgress($('audio-progress-bar'), $('audio-progress-text'), ratio, 'Encoding MP3 · ' + Math.round(ratio * 100) + '%');
      });
    } else {
      job = new Promise(function (resolve) {
        setTimeout(function () { resolve(encodeWav(working)); }, 20);
      });
    }

    job.then(function (blob) {
      if (audioState.resultUrl) URL.revokeObjectURL(audioState.resultUrl);
      audioState.resultUrl = URL.createObjectURL(blob);
      audioState.resultBlob = blob;

      var ext = isMp3 ? 'mp3' : 'wav';
      var label = isMp3 ? 'MP3 · ' + bitrate + ' kbps' : 'WAV · 16-bit';
      var outName = baseName(audioState.file.name) + '-trimmed.' + ext;
      var sourceSize = audioState.file.size;
      var diff = blob.size - sourceSize;

      $('audio-out-size').textContent = fmtBytes(blob.size);
      $('audio-out-format').textContent = label;
      $('audio-out-len').textContent = fmtTime(end - start);
      $('audio-out-range').textContent = fmtTime(start) + ' – ' + fmtTime(end);
      $('audio-out-src-size').textContent = fmtBytes(sourceSize);
      $('audio-out-saved').textContent = diff < 0
        ? Math.abs(diff / sourceSize * 100).toFixed(0) + '% smaller than the source'
        : Math.abs(diff / sourceSize * 100).toFixed(0) + '% larger than the source';

      var player = $('audio-player');
      player.src = audioState.resultUrl;
      player.load();

      var link = $('audio-download');
      link.href = audioState.resultUrl;
      link.download = outName;
      link.textContent = 'Download ' + outName + ' (' + fmtBytes(blob.size) + ')';

      $('audio-result-note').textContent = (end - start) < audioState.buffer.duration - 0.05
        ? 'Only ' + fmtTime(start) + ' to ' + fmtTime(end) + ' was kept; the rest of the file is not in this output.'
        : 'The whole file was kept at its original length (' + fmtTime(audioState.buffer.duration) + ').';

      $('audio-result-empty').hidden = true;
      $('audio-result').hidden = false;
      $('audio-progress').hidden = true;
      $('audio-progress-text').hidden = true;
      setBusy(button, false);
      setStatus($('audio-status'), 'Done.');
    }).catch(function (err) {
      $('audio-progress').hidden = true;
      $('audio-progress-text').hidden = true;
      setBusy(button, false);
      setStatus($('audio-status'), '');
      showError($('audio-error'), fail(err));
    });
  }

  function audioReset() {
    audioStopPlayback();
    if (audioState.resultUrl) URL.revokeObjectURL(audioState.resultUrl);
    if (audioState.ctx && audioState.ctx.state !== 'closed') {
      try { audioState.ctx.close(); } catch (e) { /* ignore */ }
    }
    audioState = {
      file: null, buffer: null, ctx: null, start: 0, end: 0, playing: false,
      source: null, startedAt: 0, playOffset: 0, raf: 0, peaks: null, peakMax: 1,
      dragHandle: null, resultUrl: null, resultBlob: null
    };
    $('audio-file').hidden = true;
    $('audio-loaded').hidden = true;
    $('audio-result').hidden = true;
    $('audio-result-empty').hidden = false;
    $('audio-convert').disabled = true;
    $('audio-progress').hidden = true;
    $('audio-progress-text').hidden = true;
    $('audio-playhead').textContent = '0:00.0';
    showError($('audio-error'), '');
    showNote($('audio-note'), '');
    setStatus($('audio-status'), '');
    var canvas = $('audio-wave');
    if (canvas) {
      var ctx2 = canvas.getContext('2d');
      ctx2.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function initAudioTool() {
    if (!$('audio-drop')) return;

    wireDropzone($('audio-drop'), $('audio-input'), audioLoad);
    audioInitWaveEvents();

    $('audio-play').addEventListener('click', audioPlay);
    $('audio-stop').addEventListener('click', function () {
      audioStopPlayback();
      $('audio-playhead').textContent = fmtTime(audioState.start);
    });
    $('audio-reset').addEventListener('click', audioReset);

    $('audio-start').addEventListener('change', function () {
      if (!audioState.buffer) return;
      var v = clamp(Number(this.value) || 0, 0, audioState.buffer.duration);
      audioState.start = clamp(v, 0, Math.max(0, audioState.end - 0.05));
      audioSyncUi();
    });
    $('audio-end').addEventListener('change', function () {
      if (!audioState.buffer) return;
      var v = clamp(Number(this.value) || 0, 0, audioState.buffer.duration);
      audioState.end = clamp(v, Math.min(audioState.buffer.duration, audioState.start + 0.05), audioState.buffer.duration);
      audioSyncUi();
    });

    $('audio-full').addEventListener('click', function () {
      if (!audioState.buffer) return;
      audioState.start = 0;
      audioState.end = audioState.buffer.duration;
      audioSyncUi();
    });
    $('audio-playhead-start').addEventListener('click', function () {
      if (!audioState.buffer) return;
      var pos = audioState.playing
        ? clamp(audioState.playOffset + (audioState.ctx.currentTime - audioState.startedAt), audioState.start, audioState.end)
        : audioState.start;
      audioState.start = clamp(pos, 0, Math.max(0, audioState.end - 0.05));
      audioSyncUi();
    });

    $('audio-convert').addEventListener('click', audioConvert);

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(redrawWaveform, 150);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                               */
  /* ------------------------------------------------------------------ */

  function boot() {
    var year = $('year');
    if (year) year.textContent = String(new Date().getFullYear());

    initTheme();
    initTabs();
    initPdfjsWorker();
    initImageTool();
    initImg2PdfTool();
    initPdfTool();
    initAudioTool();

    // Libraries are loaded as plain scripts before this file; report a missing one once.
    if (!pdfLibReady() || !pdfjsReady()) {
      console.warn('Quick File Converter: one or more vendored libraries failed to load. PDF features may be unavailable.');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
