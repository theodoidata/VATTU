// In phiếu / báo cáo: dựng trang A4 riêng trong khung ẩn rồi gọi lệnh in của trình duyệt
import type { ExcelSheet } from './excel';

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const CSS = `
  @page { size: A4 PAGE_DIR; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, 'Segoe UI', sans-serif; font-size: 12px; color: #111; margin: 0; }
  .brand { display: flex; justify-content: space-between; font-size: 11px; color: #444; border-bottom: 1px solid #999; padding-bottom: 4px; }
  h1 { font-size: 18px; text-align: center; margin: 14px 0 2px; text-transform: uppercase; }
  .sub { text-align: center; color: #444; margin-bottom: 12px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 24px; margin-bottom: 10px; }
  .meta b { font-weight: 600; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { border: 1px solid #777; padding: 4px 6px; vertical-align: top; }
  th { background: #eef3fb; font-weight: 700; text-align: left; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  h2 { font-size: 14px; margin: 16px 0 4px; }
  .sign { display: grid; gap: 12px; margin-top: 24px; text-align: center; page-break-inside: avoid; }
  .sign div { min-height: 90px; }
  .sign b { display: block; }
  .sign i { font-size: 11px; color: #555; }
  .foot { margin-top: 14px; font-size: 10px; color: #666; text-align: right; }
`;

export type PrintOpts = {
  title: string; subtitle?: string; branch?: string;
  meta?: [string, string | null | undefined][];
  body: string;
  signatures?: string[];
  landscape?: boolean;
};

export function printPage({ title, subtitle, branch, meta, body, signatures, landscape }: PrintOpts) {
  const now = new Date().toLocaleString('vi-VN');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${CSS.replace('PAGE_DIR', landscape ? 'landscape' : 'portrait')}</style></head><body>
<div class="brand"><span><b>NHA KHOA QUỐC TẾ</b>${branch ? ' · ' + esc(branch) : ''}</span><span>THEODOIVATTU</span></div>
<h1>${esc(title)}</h1>${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
${meta?.length ? `<div class="meta">${meta.map(([k, v]) => `<div>${esc(k)}: <b>${esc(v || '—')}</b></div>`).join('')}</div>` : ''}
${body}
${signatures?.length ? `<div class="sign" style="grid-template-columns: repeat(${signatures.length}, 1fr)">${signatures.map(s => `<div><b>${esc(s)}</b><i>(Ký, ghi rõ họ tên)</i></div>`).join('')}</div>` : ''}
<div class="foot">In lúc ${esc(now)}</div>
</body></html>`;
  // Khung ẩn: không bị trình duyệt chặn cửa sổ bật lên
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open(); doc.write(html); doc.close();
  const go = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
  };
  setTimeout(go, 250);
}

/** Bảng HTML từ danh sách cột (dùng chung định nghĩa cột với Xuất Excel) */
export function sheetTable(s: ExcelSheet, withStt = true) {
  const head = `<tr>${withStt ? '<th class="num">STT</th>' : ''}${s.columns.map(c => `<th>${esc(c.header)}</th>`).join('')}</tr>`;
  const rows = s.rows.map((r, i) => `<tr>${withStt ? `<td class="num">${i + 1}</td>` : ''}${s.columns.map(c => {
    const v = c.get(r);
    return typeof v === 'number' ? `<td class="num">${esc(v.toLocaleString('vi-VN'))}</td>` : `<td>${esc(v)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

/** In báo cáo: mỗi sheet là 1 bảng */
export function printSheets(title: string, subtitle: string, sheets: ExcelSheet[], branch?: string) {
  const wide = sheets.some(s => s.columns.length > 8);
  printPage({
    title, subtitle, branch, landscape: wide,
    body: sheets.map(s => `${sheets.length > 1 ? `<h2>${esc(s.name)}</h2>` : ''}${sheetTable(s)}`).join(''),
  });
}
