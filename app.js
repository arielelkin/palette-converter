(function () {
  const dropZone = document.getElementById('dropZone');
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

  const MAX_COLORS = 2048;
  let currentPalette = null;
  let currentAseUrl = null;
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
    downloadBtn.disabled = true;
    copyHexesBtn.disabled = true;
    currentPalette = null;
    revokeAseUrl();
  }

  function revokeAseUrl() {
    if (currentAseUrl) {
      URL.revokeObjectURL(currentAseUrl);
      currentAseUrl = null;
    }
  }

  function updateStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.style.color = isError ? '#fca5a5' : '#e2e8f0';
  }

  function handleFile(file) {
    if (!file) return;
    const reader = new FileReader();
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
    reader.onerror = () => updateStatus('Could not read that file.', true);
    reader.readAsText(file);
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
    currentOutputName = outputName || 'palette.ase';
    fileNameEl.textContent = inputName || 'Loaded palette';
    colorCountEl.textContent = `${palette.colors.length} colors`;
    paletteNameEl.textContent = palette.name;

    renderPalette(palette.colors);
    const aseBlob = buildAseBlob(palette);
    revokeAseUrl();
    currentAseUrl = URL.createObjectURL(aseBlob);
    downloadBtn.disabled = false;
    copyHexesBtn.disabled = false;
    updateStatus('Palette ready. Click “Download .ase” to save.');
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
      const rgbEl = document.createElement('span');
      rgbEl.className = 'rgb';
      rgbEl.textContent = `${color.r}, ${color.g}, ${color.b}`;
      info.appendChild(nameEl);
      info.appendChild(hexEl);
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
    const signature = ['A', 'S', 'E', 'F'];
    signature.forEach((char, idx) => view.setUint8(idx, char.charCodeAt(0)));
    offset = 4;

    // Version: 00 01 00 00
    view.setUint16(offset, 0x0001, false);
    offset += 2;
    view.setUint16(offset, 0x0000, false);
    offset += 2;

    // Number of colors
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

  function triggerDownload() {
    if (!currentAseUrl || !currentPalette) return;
    const a = document.createElement('a');
    a.href = currentAseUrl;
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

  // Wire up events
  pickFileBtn.addEventListener('click', () => fileInput.click());
  loadSampleBtn.addEventListener('click', () => {
    try {
      const palette = parseGpl(sampleGpl);
      applyPalette(palette, 'sample.ase', 'Sample palette');
      updateStatus('Loaded sample palette.');
    } catch (err) {
      updateStatus(err.message, true);
    }
  });
  copyHexesBtn.addEventListener('click', copyHexes);
  downloadBtn.addEventListener('click', triggerDownload);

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
  resetPreview();
  updateStatus('Waiting for a .gpl file…');
})();
