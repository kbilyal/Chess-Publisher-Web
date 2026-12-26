import { read, utils, SSF, write } from './xlsx.mjs';
import { detect, delimited, fields, plan } from './spreadsheet.mjs';
let book, rows, records;
// Serialize reads so a large earlier file cannot replace the sheet under a newer preview.
let pending = Promise.resolve();
self.onmessage = ({ data }) =>
  (pending = pending.then(async () => {
    try {
      if (data.query) {
        const { q, order } = data.query;
        const indices = [];
        for (let i = 0; i < records.length; i++) {
          if (!q || Object.values(records[i].p).join(' ').toLowerCase().includes(q)) indices.push(i);
        }
        if (order === 'Name') {
          const collator = new Intl.Collator();
          indices.sort((a, b) => collator.compare(records[a].p.name || '', records[b].p.name || ''));
        }
        if (order === 'Rating')
          indices.sort((a, b) => (records[b].p.rating || 0) - (records[a].p.rating || 0));
        self.postMessage({ indices, request: data.request, revision: data.revision });
        return;
      }
      if (data.report) {
        const wb = utils.book_new();
        const ws = utils.aoa_to_sheet(data.report);
        ws['!cols'] = data.report[0].map((h, i) => ({
          wch: Math.min(
            50,
            Math.max(10, ...data.report.slice(0, 200).map((row) => String(row[i] ?? '').length + 2)),
          ),
        }));
        utils.book_append_sheet(wb, ws, 'Report');
        self.postMessage({ report: write(wb, { type: 'array', bookType: 'xlsx' }) });
        return;
      }
      if (data.template) {
        const wb = utils.book_new();
        const ws = utils.aoa_to_sheet([Object.values(fields)]);
        ws['!cols'] = Object.values(fields).map((label) => ({ wch: Math.max(18, label.length + 4) }));
        utils.book_append_sheet(wb, ws, 'Participants');
        self.postMessage({ template: write(wb, { type: 'array', bookType: 'xlsx' }) });
        return;
      }
      if (data.file) {
        const file = data.file;
        if (file.size > 16 * 1024 * 1024) throw Error('File exceeds 16 MB.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        book = null;
        if (/\.xlsx?$/i.test(file.name)) {
          if (!((bytes[0] === 80 && bytes[1] === 75) || (bytes[0] === 208 && bytes[1] === 207)))
            throw Error('Invalid Excel file.');
          book = read(bytes, { type: 'array', cellNF: true, sheetRows: 30001 });
          data.sheet = 0;
        } else {
          const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8';
          rows = delimited(
            new TextDecoder(encoding, { fatal: true }).decode(bytes),
            /\.tsv$/i.test(file.name) ? '\t' : null,
          );
        }
      }
      if (data.sheet != null) {
        const ws = book.Sheets[book.SheetNames[data.sheet]];
        if (!ws?.['!ref']) rows = [];
        else {
          const { e } = utils.decode_range(ws['!fullref'] || ws['!ref']);
          if (e.r >= 30000 || e.c >= 128 || (e.r + 1) * (e.c + 1) > 1000000)
            throw Error('Sheet too large. Remove unused rows or columns.');
          rows = Array.from({ length: e.r + 1 }, (_, r) =>
            Array.from({ length: e.c + 1 }, (_, c) => {
              const address = utils.encode_cell({ r, c }),
                cell = ws[address];
              if (!cell) return '';
              if (cell.t === 'e' || (cell.f && cell.v == null))
                throw Error('Check formula or error at ' + address);
              if (cell.t === 'n' && SSF.is_date(cell.z || '')) {
                const date = SSF.parse_date_code(cell.v, { date1904: book.Workbook?.WBProps?.date1904 });
                if (date) return [date.y, date.m, date.d].join('/');
              }
              return String(
                cell.t === 'n' && !/^0+$/.test(cell.z || '') ? cell.v : (cell.w ?? cell.v ?? ''),
              ).trim();
            }),
          );
        }
      }
      if (data.mapping) {
        records = plan({ ...data, rows });
        self.postMessage({ records, revision: data.revision });
      } else {
        const meta = detect(rows, data.start);
        self.postMessage({
          ...meta,
          revision: data.revision,
          sheets: book?.SheetNames || [],
          count: rows.length,
          sample: rows.slice(meta.start + 1, meta.start + 3),
        });
      }
    } catch (e) {
      self.postMessage({ error: e.message, revision: data.revision });
    }
  }));
