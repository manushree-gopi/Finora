// src/utils/proofPdf.js
// Builds ONE PDF: report pages first, then every proof (bill photo, UPI
// screenshot or PDF bill) on the pages after it.

import { getFile } from './fileStore';
import { formatMoney, asArray } from './reportExport';
import { formatDisplayDate } from './dateUtils';

const FONT = '"Segoe UI", Arial, "Noto Sans Tamil", "Nirmala UI", sans-serif';

// Canvas sizes (A4 at about 200 dpi)
const LAND = { w: 2339, h: 1654 }; // report pages
const PORT = { w: 1654, h: 2339 }; // proof pages
const MARGIN = 80;

// A4 in PDF points
const A4 = { w: 595.28, h: 841.89 };

const newCanvas = (w, h) => {
  const canvas = document.createElement('canvas');

  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#111111';
  ctx.textBaseline = 'alphabetic';

  return canvas;
};

const setFont = (ctx, size, bold = false) => {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
};

const toJpegBytes = (canvas) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Could not create the page image.'));
          return;
        }

        try {
          resolve(new Uint8Array(await blob.arrayBuffer()));
        } catch (error) {
          reject(error);
        }
      },
      'image/jpeg',
      0.92
    );
  });

// Breaks text into lines that fit maxWidth (also breaks very long words)
const wrapText = (ctx, text, maxWidth) => {
  const words = String(text === null || text === undefined ? '' : text)
    .split(/\s+/)
    .filter(Boolean);
  const lines = [];
  let line = '';

  words.forEach((original) => {
    let word = original;

    while (ctx.measureText(word).width > maxWidth && word.length > 1) {
      let cut = word.length - 1;

      while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) {
        cut -= 1;
      }

      if (line) {
        lines.push(line);
        line = '';
      }

      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }

    const test = line ? `${line} ${word}` : word;

    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  });

  if (line) lines.push(line);

  return lines.length > 0 ? lines : [''];
};

// ---------------------------------------------------------------------------
// Report pages (landscape)
// ---------------------------------------------------------------------------
const renderReportPages = ({ title, subtitle, blocks }) => {
  const pages = [];
  const avail = LAND.w - 2 * MARGIN;
  const PAD = 12;
  const LH = 34;
  let ctx = null;
  let y = MARGIN;

  const startPage = () => {
    const canvas = newCanvas(LAND.w, LAND.h);

    ctx = canvas.getContext('2d');
    ctx.textBaseline = 'alphabetic';
    pages.push(canvas);
    y = MARGIN;
  };

  startPage();

  ctx.fillStyle = '#111111';
  setFont(ctx, 54, true);
  ctx.fillText(String(title || 'Report'), MARGIN, y + 50);
  y += 76;

  if (subtitle) {
    ctx.fillStyle = '#555555';
    setFont(ctx, 28);
    ctx.fillText(String(subtitle), MARGIN, y + 24);
    y += 56;
  }

  asArray(blocks).forEach((block) => {
    const headers = Array.isArray(block.headers) ? block.headers : [];
    const rows = Array.isArray(block.rows) ? block.rows.filter(Array.isArray) : [];
    const cols = headers.length || (rows[0] ? rows[0].length : 1);

    if (y + 220 > LAND.h - MARGIN) startPage();

    if (block.heading) {
      ctx.fillStyle = '#111111';
      setFont(ctx, 36, true);
      ctx.fillText(String(block.heading), MARGIN, y + 32);
      y += 60;
    }

    // Column widths: as wide as the content needs, then fitted to the page
    let natural = Array(cols).fill(0);

    setFont(ctx, 26, true);
    headers.forEach((h, i) => {
      if (i < cols) natural[i] = Math.min(ctx.measureText(String(h)).width, 520);
    });

    setFont(ctx, 26, false);
    rows.forEach((row) => {
      row.forEach((cell, i) => {
        if (i >= cols) return;

        const width = Math.min(
          ctx.measureText(String(cell === null || cell === undefined ? '' : cell)).width,
          520
        );

        if (width > natural[i]) natural[i] = width;
      });
    });

    natural = natural.map((w) => w + 2 * PAD);

    const sum = natural.reduce((a, b) => a + b, 0) || 1;
    const widths = natural.map((w) => (w * avail) / sum);

    const layoutRow = (cells, bold) => {
      setFont(ctx, 26, bold);

      let maxLines = 1;
      const lines = widths.map((w, i) => {
        const wrapped = wrapText(ctx, cells[i], w - 2 * PAD);

        if (wrapped.length > maxLines) maxLines = wrapped.length;

        return wrapped;
      });

      return { lines, height: maxLines * LH + 2 * PAD };
    };

    const paintRow = (layout, header) => {
      let x = MARGIN;

      if (header) {
        ctx.fillStyle = '#eeeeee';
        ctx.fillRect(MARGIN, y, avail, layout.height);
      }

      ctx.strokeStyle = '#aaaaaa';
      ctx.lineWidth = 1.5;
      setFont(ctx, 26, header);

      widths.forEach((w, i) => {
        ctx.strokeRect(x, y, w, layout.height);
        ctx.fillStyle = '#111111';

        layout.lines[i].forEach((line, lineIndex) => {
          ctx.fillText(line, x + PAD, y + PAD + (lineIndex + 1) * LH - 9);
        });

        x += w;
      });

      y += layout.height;
    };

    const placeRow = (cells, header) => {
      const layout = layoutRow(cells, header);

      if (y + layout.height > LAND.h - MARGIN) {
        startPage();

        // Repeat the column titles on the new page
        if (!header && headers.length > 0) {
          paintRow(layoutRow(headers, true), true);
        }
      }

      paintRow(layout, header);
    };

    if (headers.length > 0) placeRow(headers, true);

    if (rows.length === 0) {
      placeRow(['No data'], false);
    } else {
      rows.forEach((row) => placeRow(row, false));
    }

    y += 44;
  });

  return pages;
};

// ---------------------------------------------------------------------------
// Proof pages (portrait)
// ---------------------------------------------------------------------------
const drawLabel = (ctx, label) => {
  const maxWidth = PORT.w - 2 * MARGIN;
  let y = MARGIN;

  ctx.fillStyle = '#111111';
  setFont(ctx, 36, true);

  wrapText(ctx, label, maxWidth)
    .slice(0, 3)
    .forEach((line) => {
      ctx.fillText(line, MARGIN, y + 34);
      y += 48;
    });

  return y + 16;
};

const messagePage = (label, message) => {
  const canvas = newCanvas(PORT.w, PORT.h);
  const ctx = canvas.getContext('2d');
  const y = drawLabel(ctx, label);

  ctx.fillStyle = '#555555';
  setFont(ctx, 30);

  wrapText(ctx, message, PORT.w - 2 * MARGIN).forEach((line, index) => {
    ctx.fillText(line, MARGIN, y + 30 + index * 42);
  });

  return canvas;
};

const loadImage = (blob) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The picture could not be read.'));
    };

    img.src = url;
  });

const imagePage = async (label, blob) => {
  const img = await loadImage(blob);
  const canvas = newCanvas(PORT.w, PORT.h);
  const ctx = canvas.getContext('2d');
  const top = drawLabel(ctx, label);

  const boxW = PORT.w - 2 * MARGIN;
  const boxH = PORT.h - MARGIN - top;
  const scale = Math.min(boxW / img.width, boxH / img.height, 1.5);
  const w = img.width * scale;
  const h = img.height * scale;
  const x = MARGIN + (boxW - w) / 2;

  ctx.drawImage(img, x, top, w, h);
  ctx.strokeStyle = '#bbbbbb';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, top, w, h);

  return canvas;
};

// ---------------------------------------------------------------------------
// Public: create and download the PDF
// proofs = [{ doc, label }]
// Returns '' when everything worked, otherwise a message to show.
// ---------------------------------------------------------------------------
export const downloadReportPdf = async ({
  title,
  subtitle = '',
  blocks = [],
  proofs = [],
  fileName = 'report-with-proofs.pdf',
}) => {
  try {
    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.create();

    const addCanvasPage = async (canvas, landscape) => {
      const image = await out.embedJpg(await toJpegBytes(canvas));
      const width = landscape ? A4.h : A4.w;
      const height = landscape ? A4.w : A4.h;
      const page = out.addPage([width, height]);

      page.drawImage(image, { x: 0, y: 0, width, height });
    };

    for (const canvas of renderReportPages({ title, subtitle, blocks })) {
      await addCanvasPage(canvas, true);
    }

    const list = asArray(proofs).filter((item) => item && item.doc);
    let skipped = 0;

    for (let i = 0; i < list.length; i++) {
      const { doc, label } = list[i];
      const heading = `Proof ${i + 1} of ${list.length}: ${label || doc.title || ''}`;

      let saved = null;

      try {
        saved = await getFile(doc.id);
      } catch (error) {
        saved = null;
      }

      if (!saved || !saved.blob) {
        skipped += 1;
        await addCanvasPage(
          messagePage(heading, 'This file could not be found in your browser storage.'),
          false
        );
        continue;
      }

      const type = String(doc.fileType || saved.type || saved.blob.type || '').toLowerCase();
      const name = String(doc.fileName || saved.name || '').toLowerCase();
      const isPdf = type === 'application/pdf' || name.endsWith('.pdf');

      try {
        if (isPdf) {
          // A title page first, then the original pages of the PDF bill
          const source = await PDFDocument.load(await saved.blob.arrayBuffer(), {
            ignoreEncryption: true,
          });
          const copied = await out.copyPages(source, source.getPageIndices());

          await addCanvasPage(
            messagePage(heading, `PDF file: ${doc.fileName || doc.title || ''}. Its pages follow.`),
            false
          );
          copied.forEach((page) => out.addPage(page));
        } else {
          await addCanvasPage(await imagePage(heading, saved.blob), false);
        }
      } catch (error) {
        skipped += 1;
        await addCanvasPage(
          messagePage(heading, 'This file could not be added to the PDF.'),
          false
        );
      }
    }

    const bytes = await out.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);

    return skipped > 0
      ? `The PDF was created, but ${skipped} proof ${skipped === 1 ? 'file' : 'files'} could not be added.`
      : '';
  } catch (error) {
    return 'The PDF with proofs could not be created. Please try again.';
  }
};

// ---------------------------------------------------------------------------
// Helper for the Expense report: bills attached to the given expenses
// ---------------------------------------------------------------------------
export const proofDocsForExpenses = (expenses, documents) => {
  const docs = asArray(documents);
  const result = [];

  asArray(expenses).forEach((expense) => {
    const attached = docs
      .filter(
        (doc) =>
          doc.link &&
          doc.link.type === 'expense' &&
          String(doc.link.id) === String(expense.id)
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

    attached.forEach((doc, index) => {
      result.push({
        doc,
        label:
          `Expense: ${expense.description || 'Expense'} - ${formatMoney(expense.amount)}` +
          ` - ${formatDisplayDate(expense.date)}` +
          (attached.length > 1 ? ` (Bill ${index + 1})` : ''),
      });
    });
  });

  return result;
};