# Quick File Converter

Four free file utilities that run **entirely in the browser**. No upload, no account, no queue:
every byte stays on the device that opened the page.

**Live:** https://come0100-jpg.github.io/quick-file-converter/

## Tools

| Tab | What it does | Under the hood |
| --- | --- | --- |
| `#image` Image Converter & Compressor | PNG ↔ JPEG ↔ WebP ↔ BMP, quality 10–100 %, optional max-width resize, before/after size comparison | Canvas API + a small 24-bit BMP writer |
| `#img2pdf` Images ↔ PDF | Many images into one PDF (A4 or image-sized pages, margin options); PDF pages out as PNG/JPG, single downloads or one ZIP | pdf-lib, pdf.js |
| `#pdf` PDF Merge & Split | Join several PDFs in list order; keep a page range (`1-3, 5`) from one PDF | pdf-lib |
| `#audio` Audio Converter & Trimmer | Waveform preview, drag the selection edges, export WAV or MP3 (128/192/320 kbps); reads the audio track of MP4/M4V/MOV/WebM video | Web Audio API + lamejs |

## Privacy

- No `fetch` or XHR for your files, no cookies. Page views are counted with Google Analytics 4 (`G-DNGVSZ3SN9`). All conversion libraries are served from this repository.
- Files are read with `FileReader`/`File` APIs, processed in memory, and released when the tab closes.
- Downloads are generated locally as blob URLs; nothing is written to any server.
- The only outside links are in the footer (blog, sibling tools, Gumroad store) and they open in a new tab.

## Project layout

```
index.html          single page, four hash-routed tool panels
style.css           editorial light/dark theme (system preference + localStorage override)
app.js              all tool logic, no build step
vendor/pdf-lib.min.js       pdf-lib 1.17.1 (UMD)
vendor/pdf.min.js           pdf.js 3.11.174 (UMD build)
vendor/pdf.worker.min.js    pdf.js worker, loaded from the same origin
vendor/lame.min.js          lamejs 1.2.1
robots.txt, sitemap.xml
test-fixtures/      sample PNG/JPG/WebP, 2-page PDF, WAV/MP3/WebM, short MP4 used for verification
```

## Notes and limits

- **HEIC/HEIF** photos (iPhone default) cannot be decoded by browsers; export as JPEG first.
- **WebP output** needs a browser that can encode WebP (Chrome, Edge, Firefox, Safari 14+). The option disables itself otherwise.
- **Audio codecs** depend on the browser. AAC in MP4 works in current Chrome/Edge/Safari/Firefox; AC-3, E-AC-3, DTS and some 5.1 camera files do not. The page explains this instead of failing silently.
- **Encrypted PDFs** are rejected with an explanation; print-to-PDF from a reader removes the encryption.
- Merging/splitting preserves page content and rotation; bookmarks, AcroForm fields and cross-page annotations are not carried over.
- MP3 encoding is synchronous inside chunked timers, so a very long file keeps the tab busy while the progress bar runs.

## Local use

Any static file server works, for example:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

The pdf.js worker must be served from the same origin (`vendor/pdf.worker.min.js`), which is why the libraries are vendored instead of loaded from a CDN.

## Credits

Built by Everyday Smart Living — [blog](https://everydaysmartliving-tips.blogspot.com) ·
[sibling tools](https://come0100-jpg.github.io/everyday-smart-tools/) ·
[digital downloads](https://comealive8.gumroad.com).

pdf-lib (MIT), pdf.js (Apache-2.0), lamejs (LGPL-3.0).
