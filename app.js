(function () {
  const dropZone = document.getElementById('dropZone');
  const dropLabel = document.getElementById('dropLabel');
  const dropHint = document.getElementById('dropHint');
  const fileInput = document.getElementById('fileInput');
  const statusEl = document.getElementById('status');
  const fileNameEl = document.getElementById('fileName');
  const colorCountEl = document.getElementById('colorCount');
  const paletteGrid = document.getElementById('paletteGrid');
  const paletteNameEl = document.getElementById('paletteName');
  const downloadBtn = document.getElementById('downloadBtn');
  const pickFileBtn = document.getElementById('pickFile');
  const loadSampleBtn = document.getElementById('loadSample');
  const copyHexesBtn = document.getElementById('copyHexes');
  const modeGplAseBtn = document.getElementById('modeGplAse');
  const modeAseGplBtn = document.getElementById('modeAseGpl');
  const modeHint = document.getElementById('modeHint');

  const MAX_COLORS = 2048;
  const MODES = {
    GPL2ASE: 'gpl2ase',
    ASE2GPL: 'ase2gpl',
  };

  let currentMode = MODES.GPL2ASE;
  let currentPalette = null;
  let currentOutputUrl = null;
  let currentOutputName = 'palette.ase';

  const sampleGpl = `GIMP Palette
Name: Sea Glass Mini
Columns: 0
# cool pastel brights
  12  34  98 Midnight
  45 160  88 Succulent
 222 140  48 Marigold
  73 217 255 Sky
  14  14  18 Coal
`;

  function resetPreview() {
    paletteGrid.innerHTML = '';
    paletteNameEl.textContent = '—';
    colorCountEl.textContent = '';
    fileNameEl.textContent = 'No file selected';
    downloadBtn.disabled = true;
    copyHexesBtn.disabled = true;
    currentPalette = null;
    revokeOutputUrl();
  }

  function revokeOutputUrl() {
    if (currentOutputUrl) {
      URL.revokeObjectURL(currentOutputUrl);
      currentOutputUrl = null;
    }
  }

  function updateStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.style.color = isError ? '#fca5a5' : '#e2e8f0';
  }

  function setMode(mode) {
    currentMode = mode;
    modeGplAseBtn.classList.toggle('active', mode === MODES.GPL2ASE);
    modeAseGplBtn.classList.toggle('active', mode === MODES.ASE2GPL);
    fileInput.accept = mode === MODES.GPL2ASE ? '.gpl' : '.ase';
    dropLabel.textContent = mode === MODES.GPL2ASE
      ? 'Drop your .gpl here or click to browse'
      : 'Drop your .ase here or click to browse';
    dropHint.textContent = 'No uploads. Everything runs locally in this tab.';
    modeHint.textContent = mode === MODES.GPL2ASE ? 'Input: .gpl · Output: .ase' : 'Input: .ase · Output: .gpl';
    downloadBtn.textContent = mode === MODES.GPL2ASE ? 'Download .ase' : 'Download .gpl';
    updateStatus(mode === MODES.GPL2ASE ? 'Waiting for a .gpl file…' : 'Waiting for an .ase file…');
    resetPreview();
  }

  function handleFile(file) {
    if (!file) return;
    const ext = file.name.toLowerCase();
    if (currentMode === MODES.GPL2ASE && !ext.endsWith('.gpl')) {
      updateStatus('In GPL → ASE mode, please provide a .gpl file.', true);
      return;
    }
    if (currentMode === MODES.ASE2GPL && !ext.endsWith('.ase')) {
      updateStatus('In ASE → GPL mode, please provide an .ase file.', true);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => updateStatus('Could not read that file.', true);

    if (currentMode === MODES.GPL2ASE) {
      reader.onload = (event) => {
        try {
          const text = event.target.result;
          const palette = parseGpl(text);
          const outputName = file.name.endsWith('.gpl')
            ? file.name.replace(/\.gpl$/i, '.ase')
            : `${file.name}.ase`;
          applyPalette(palette, outputName, file.name);
        } catch (err) {
          console.error(err);
          updateStatus(err.message || 'Failed to read .gpl file', true);
          resetPreview();
        }
      };
      reader.readAsText(file);
    } else {
      reader.onload = (event) => {
        try {
          const buffer = event.target.result;
          const palette = parseAse(buffer);
          const outputName = file.name.endsWith('.ase')
            ? file.name.replace(/\.ase$/i, '.gpl')
            : `${file.name}.gpl`;
          applyPalette(palette, outputName, file.name);
        } catch (err) {
          console.error(err);
          updateStatus(err.message || 'Failed to read .ase file', true);
          resetPreview();
        }
      };
      reader.readAsArrayBuffer(file);
    }
  }

  function parseGpl(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (!lines[0] || !lines[0].startsWith('GIMP Palette')) {
      throw new Error('Not a valid GIMP .gpl file (missing "GIMP Palette" header).');
    }

    let paletteName = 'Palette';
    const colors = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (!raw) continue;
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#')) continue;
      if (line.startsWith('GIMP Palette')) continue;
      if (/^Columns:/i.test(line)) continue;
      if (/^Name:/i.test(line)) {
        const name = line.slice(5).trim();
        if (name) paletteName = name;
        continue;
      }

      const match = line.match(/^(\d+)\s+(\d+)\s+(\d+)(?:\s+(.+))?/);
      if (match) {
        const r = parseInt(match[1], 10);
        const g = parseInt(match[2], 10);
        const b = parseInt(match[3], 10);
        validateChannel(r);
        validateChannel(g);
        validateChannel(b);
        const hex = toHex(r, g, b);
        const name = (match[4] || '').trim() || `#${hex}`;
        colors.push({ r, g, b, hex, name });
      }
    }

    if (!colors.length) {
      throw new Error('No colors found in this .gpl file.');
    }

    if (colors.length > MAX_COLORS) {
      throw new Error(`Palette has ${colors.length} colors. This tool supports up to ${MAX_COLORS}.`);
    }

    return { name: paletteName, colors };
  }

  function parseAse(buffer) {
    const view = new DataView(buffer);
    const bytes = view.byteLength;
    let offset = 0;
    const expect = (count) => {
      if (offset + count > bytes) {
        throw new Error('ASE file is truncated.');
      }
    };

    expect(12);
    const signature =
      String.fromCharCode(view.getUint8(0)) +
      String.fromCharCode(view.getUint8(1)) +
      String.fromCharCode(view.getUint8(2)) +
      String.fromCharCode(view.getUint8(3));
    if (signature !== 'ASEF') {
      throw new Error('Not a valid ASE file (missing ASEF header).');
    }

    offset = 4;
    const versionMajor = view.getUint16(offset, false);
    offset += 2;
    const versionMinor = view.getUint16(offset, false);
    offset += 2;
    const blockCount = view.getUint32(offset, false);
    offset += 4;
    // versionMajor/versionMinor are read for completeness; values are not used otherwise.

    const colors = [];

    for (let i = 0; i < blockCount; i++) {
      expect(6);
      const blockType = view.getUint16(offset, false);
      offset += 2;
      const blockLength = view.getUint32(offset, false);
      offset += 4;
      expect(blockLength);
      const blockStart = offset;

      if (blockType === 0x0001) {
        const nameLength = view.getUint16(offset, false);
        offset += 2;
        let name = '';
        for (let n = 0; n < nameLength; n++) {
          const charCode = view.getUint16(offset, false);
          offset += 2;
          if (charCode !== 0) {
            name += String.fromCharCode(charCode);
          }
        }

        const modeChars = [];
        for (let m = 0; m < 4; m++) {
          modeChars.push(String.fromCharCode(view.getUint8(offset + m)));
        }
        const mode = modeChars.join('');
        offset += 4;

        if (mode !== 'RGB ') {
          throw new Error(`Unsupported color mode "${mode.trim() || mode}" in ASE file.`);
        }

        const r = Math.round(view.getFloat32(offset, false) * 255);
        offset += 4;
        const g = Math.round(view.getFloat32(offset, false) * 255);
        offset += 4;
        const b = Math.round(view.getFloat32(offset, false) * 255);
        offset += 4;

        // color type (00 global, 01 spot, 02 normal)
        offset += 2;

        validateChannel(r);
        validateChannel(g);
        validateChannel(b);
        const hex = toHex(r, g, b);
        colors.push({ r, g, b, hex, name: name || `#${hex}` });
      } else {
        // skip non-color blocks
        offset += blockLength;
      }

      // ensure we move to the end of the block even if parsing consumed less
      offset = blockStart + blockLength;
    }

    if (!colors.length) {
      throw new Error('No RGB colors found in this .ase file.');
    }

    if (colors.length > MAX_COLORS) {
      throw new Error(`Palette has ${colors.length} colors. This tool supports up to ${MAX_COLORS}.`);
    }

    return { name: 'ASE Palette', colors };
  }

  function validateChannel(value) {
    if (Number.isNaN(value) || value < 0 || value > 255) {
      throw new Error('RGB values must be between 0 and 255.');
    }
  }

  function toHex(r, g, b) {
    return [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function applyPalette(palette, outputName, inputName) {
    currentPalette = palette;
    currentOutputName = outputName || (currentMode === MODES.GPL2ASE ? 'palette.ase' : 'palette.gpl');
    fileNameEl.textContent = inputName || 'Loaded palette';
    colorCountEl.textContent = `${palette.colors.length} colors`;
    paletteNameEl.textContent = palette.name;

    renderPalette(palette.colors);
    const blob = currentMode === MODES.GPL2ASE ? buildAseBlob(palette) : buildGplBlob(palette);
    revokeOutputUrl();
    currentOutputUrl = URL.createObjectURL(blob);
    downloadBtn.disabled = false;
    copyHexesBtn.disabled = false;
    downloadBtn.textContent = currentMode === MODES.GPL2ASE ? 'Download .ase' : 'Download .gpl';
    updateStatus(
      currentMode === MODES.GPL2ASE
        ? 'Palette ready. Click “Download .ase” to save.'
        : 'Palette ready. Click “Download .gpl” to save.'
    );
  }

  function renderPalette(colors) {
    paletteGrid.innerHTML = '';
    colors.forEach((color) => {
      const swatch = document.createElement('div');
      swatch.className = 'swatch';

      const chip = document.createElement('div');
      chip.className = 'color-chip';
      chip.style.background = `rgb(${color.r}, ${color.g}, ${color.b})`;

      const info = document.createElement('div');
      info.className = 'info';
      const nameEl = document.createElement('span');
      nameEl.className = 'name';
      nameEl.textContent = color.name;
      const hexEl = document.createElement('span');
      hexEl.className = 'hex';
      hexEl.textContent = `#${color.hex}`;
      const spacer = document.createElement('span');
      spacer.className = 'spacer';
      const rgbEl = document.createElement('span');
      rgbEl.className = 'rgb';
      rgbEl.textContent = `${color.r}, ${color.g}, ${color.b}`;
      info.appendChild(nameEl);
      info.appendChild(hexEl);
      info.appendChild(spacer);
      info.appendChild(rgbEl);

      swatch.appendChild(chip);
      swatch.appendChild(info);
      paletteGrid.appendChild(swatch);
    });
  }

  function buildAseBlob(palette) {
    const blockTypeColor = 0x0001;
    const headerSize = 12;

    const blocks = palette.colors.map((color) => {
      const name = (color.name || '').trim() || `#${color.hex}`;
      const charCount = name.length + 1; // includes terminator
      const blockLength = 2 + charCount * 2 + 4 + 12 + 2; // name length + name chars + mode + floats + type
      return { color, name, charCount, blockLength };
    });

    const totalSize =
      headerSize +
      blocks.reduce((sum, block) => sum + 2 + 4 + block.blockLength, 0); // type + length + payload

    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    let offset = 0;

    // File signature
    ['A', 'S', 'E', 'F'].forEach((char, idx) => view.setUint8(idx, char.charCodeAt(0)));
    offset = 4;

    // Version: 00 01 00 00
    view.setUint16(offset, 0x0001, false);
    offset += 2;
    view.setUint16(offset, 0x0000, false);
    offset += 2;

    // Number of blocks
    view.setUint32(offset, palette.colors.length, false);
    offset += 4;

    blocks.forEach(({ color, name, charCount, blockLength }) => {
      // Block type
      view.setUint16(offset, blockTypeColor, false);
      offset += 2;
      // Block length (data that follows)
      view.setUint32(offset, blockLength, false);
      offset += 4;

      // Color name length (UTF-16 units, including terminator)
      view.setUint16(offset, charCount, false);
      offset += 2;

      for (let i = 0; i < name.length; i++) {
        view.setUint16(offset, name.charCodeAt(i), false);
        offset += 2;
      }
      // String terminator
      view.setUint16(offset, 0x0000, false);
      offset += 2;

      // Color mode "RGB "
      ['R', 'G', 'B', ' '].forEach((char) => {
        view.setUint8(offset, char.charCodeAt(0));
        offset += 1;
      });

      // RGB values as big-endian float32 in 0..1 range
      view.setFloat32(offset, color.r / 255, false);
      offset += 4;
      view.setFloat32(offset, color.g / 255, false);
      offset += 4;
      view.setFloat32(offset, color.b / 255, false);
      offset += 4;

      // Color type: 0 = global
      view.setUint16(offset, 0x0000, false);
      offset += 2;
    });

    return new Blob([buffer], { type: 'application/octet-stream' });
  }

  function buildGplBlob(palette) {
    return new Blob([buildGplText(palette)], { type: 'text/plain' });
  }

  function buildGplText(palette) {
    const lines = [];
    lines.push('GIMP Palette');
    lines.push(`Name: ${palette.name || 'Palette'}`);
    lines.push('Columns: 0');
    lines.push('# Exported from GPL2ASE web app');
    palette.colors.forEach((color) => {
      const name = (color.name || '').trim() || `#${color.hex}`;
      lines.push(`${color.r.toString().padStart(3, ' ')} ${color.g.toString().padStart(3, ' ')} ${color.b.toString().padStart(3, ' ')} ${name}`);
    });
    return lines.join('\n');
  }

  function triggerDownload() {
    if (!currentOutputUrl || !currentPalette) return;
    const a = document.createElement('a');
    a.href = currentOutputUrl;
    a.download = currentOutputName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function copyHexes() {
    if (!currentPalette) return;
    const payload = currentPalette.colors.map((c) => `#${c.hex}`).join('\n');
    navigator.clipboard
      .writeText(payload)
      .then(() => updateStatus('Copied hex values to clipboard.'))
      .catch(() => updateStatus('Clipboard copy failed in this browser.', true));
  }

  function loadSample() {
    if (currentMode === MODES.GPL2ASE) {
      try {
        const palette = parseGpl(sampleGpl);
        applyPalette(palette, 'sample.ase', 'Sample GPL palette');
        updateStatus('Loaded sample GPL palette.');
      } catch (err) {
        updateStatus(err.message, true);
      }
    } else {
      try {
        const palette = parseGpl(sampleGpl);
        const blob = buildAseBlob(palette);
        blob
          .arrayBuffer()
          .then((buffer) => {
            const parsed = parseAse(buffer);
            applyPalette(parsed, 'sample.gpl', 'Sample ASE palette');
            updateStatus('Loaded sample ASE palette.');
          })
          .catch(() => updateStatus('Failed to load sample ASE palette.', true));
      } catch (err) {
        updateStatus(err.message, true);
      }
    }
  }

  // Wire up events
  pickFileBtn.addEventListener('click', () => fileInput.click());
  loadSampleBtn.addEventListener('click', loadSample);
  copyHexesBtn.addEventListener('click', copyHexes);
  downloadBtn.addEventListener('click', triggerDownload);

  modeGplAseBtn.addEventListener('click', () => setMode(MODES.GPL2ASE));
  modeAseGplBtn.addEventListener('click', () => setMode(MODES.ASE2GPL));

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragging');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragging');
    const file = e.dataTransfer.files[0];
    handleFile(file);
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  });

  // Initial state
  setMode(MODES.GPL2ASE);
})();
