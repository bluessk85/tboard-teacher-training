TBoard document tools reuse selected components from IeumOffice (upstream commit 49fdc0d2e70f31086586fc6263c886f18c780418), itself based on GenOffice. The upstream licenses and notices are included here. TBoard browser adapters and UI are newly written; rhwp WASM was gzip-compressed for asset-size compliance; generated JS adjusted to require explicit bytes.
The DOCX web editing proof of concept also uses the existing IeumOffice ZIP gate and adapts the OOXML paragraph property ordering from packages/docx-engine/src/generate.ts at the upstream revision above. TBoard wrote the browser UI and DOCX adapter; no upstream Electron bundles, fonts, or enterprise assets are included in this change.
Sources: https://github.com/pblsketch/ieumoffice ; https://github.com/genspark-ai/genoffice ; https://github.com/edwardkim/rhwp
본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
Full HWP editor: rhwp-studio browser bundle extracted from the official IeumOffice v0.14.4 arm64 signed release (release publication build Dec 23, 2026); browser adapter added by TBoard; studio assets index-DD0-r0mq.js and import-worker-DXKui9Jv.js changed to decompress engine from gzip, and index.html adds network CSP. Original WASM SHA256 f4c3d84066da1536e45a8ee9659bc7ce58c9dece86d2412521b87917df648c4c. Bundle notices also supplied in /office-studio/. No enterprise-only GenOffice modules used.
Markdown source-mode editor: sourceText.ts reuses apps/markdown/src/shared/source-text.ts from the upstream revision above (Apache-2.0). TBoard supplies the browser editor, bounded preview, and File/Blob adapter; no upstream Electron preload, fonts, enterprise assets, or AI providers are bundled.

Word studio: IeumOffice Docs 0.14.4 official renderer bundle (source 49fdc0d2e, Apache-2.0, Mainfunc Inc.). Local browser adapter only; Electron/IPC and hosted AI are not exposed. See /office-word-studio/LICENSE-IEUM.txt and NOTICE-IEUM.txt; fonts README.md, LICENSE-OFL.txt and Pretendard-OFL.txt.
Official Slides browser port: rebuilt from the pinned IeumOffice source revision with additions in tools/official-slides (browser file and command adapters, isolated frame, no native or paid AI). See /office-official-slides/LICENSE.txt, /office-official-slides/NOTICE.txt, /office-official-slides/THIRD-PARTY-NOTICES.txt, /office-official-slides/BROWSER-DEPENDENCIES.txt and /office-official-slides/Pretendard-OFL.txt.

PDF renderer: IeumOffice official 49fdc0d2e70f31086586fc6263c886f18c780418.
https://github.com/pblsketch/ieumoffice/tree/49fdc0d2e70f31086586fc6263c886f18c780418
Desktop PDF renderer and upstream mobile PDF engine (calls desktop save code with
in-memory node shims). TBoard adapter and reproducible build: tools/official-pdf.
See pdf/ for PDF.js, font, HarfBuzz notices; upstream source NOTICE and lockfile
identify additional bundled dependencies.
