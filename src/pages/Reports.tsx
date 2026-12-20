import { useMemo, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useApp } from '../lib/app-context';
import { Badge, BranchSelect, Empty, Loading, PageHeader, StockBadge, useIsMobile, useRpc, usePaged, useUnits } from '../components/ui';
import { ListSm } from '../components/mobile-list';
import { CostCell, costNote, useCosts } from '../components/cost';
import { STOCK_LEVEL, TRANSFER_STATUS, addDays, fmtDate, fmtDateTime, fmtMoney, fmtQty, fmtUnits, norm, stockLevel } from '../lib/format';
import type { MatrixRow, StockRow, Transfer, TransferStatus } from '../lib/types';
import { exportExcel, sheet, type ExcelSheet } from '../lib/excel';
import { printSheets } from '../lib/print';

/** In báo cáo bằng đúng các cột của file Excel (bỏ các cột "Tối thiểu …" cho vừa khổ giấy) */
const REPORT_TITLES: [string, string][] = [['Gia-tri-ton-kho', 'Báo cáo giá trị tồn kho'], ['Ton-kho-cac-chi-nhanh', 'Báo cáo tồn kho theo chi nhánh'], ['Ton-kho-', 'Báo cáo tồn kho'],
  ['Lich-su-dieu-chuyen', 'Báo cáo lịch sử điều chuyển'], ['Xuat-dung', 'Báo cáo xuất dùng']];
// Cột chi tiết chỉ cần trong Excel, bỏ khi in để bảng vừa trang giấy
const PRINT_SKIP = new Set(['Mã VT', 'Lô gửi', 'Lô', 'Người duyệt', 'Người gửi', 'Ngày gửi', 'Người nhận', 'Ngày nhận', 'Tiền thực nhận', 'Ghi chú giá']);
function printReport(fileName: string, sheets: ExcelSheet[]) {
  const title = REPORT_TITLES.find(([k]) => fileName.startsWith(k))?.[1] ?? 'Báo cáo';
  const d = (fileName.match(/\d{4}-\d{2}-\d{2}/g) ?? []).map(fmtDate);
  const sub = d.length === 2 ? `Từ ngày ${d[0]} đến ngày ${d[1]}` : d.length === 1 ? `Ngày ${d[0]}` : '';
  printSheets(title, sub, sheets.map(x => ({ ...x, columns: x.columns.filter(c => !c.header.startsWith('Tối thiểu ') && !PRINT_SKIP.has(c.header)) })));
}

type Tab = 'stock' | 'value' | 'transfers' | 'usage';

export default function ReportsPage() {
  const isMobile = useIsMobile();
  const { has } = useApp();
  const [tab, setTab] = useState<Tab>('stock');
  const canValue = has('inv_price_view') && has('inv_report_view_all');
  return (
    <>
      <PageHeader title="Báo cáo" description="Tồn kho, giá trị, điều chuyển và xuất dùng theo chi nhánh. Có thể in hoặc xuất ra Excel." />
      <section className="panel">
        <div className="tabs">
          <button className={tab === 'stock' ? 'active' : ''} onClick={() => setTab('stock')}>{isMobile ? 'Tồn kho' : 'Tồn kho theo chi nhánh'}</button>
          {canValue && <button className={tab === 'value' ? 'active' : ''} onClick={() => setTab('value')}>{isMobile ? 'Giá trị' : 'Giá trị tồn kho'}</button>}
          <button className={tab === 'transfers' ? 'active' : ''} onClick={() => setTab('transfers')}>{isMobile ? 'Điều chuyển' : 'Lịch sử điều chuyển'}</button>
          <button className={tab === 'usage' ? 'active' : ''} onClick={() => setTab('usage')}>{isMobile ? 'Xuất dùng' : 'Lịch sử xuất dùng'}</button>
        </div>
        {tab === 'stock' && (has('inv_report_view_all') ? <StockMatrix /> : <OwnStock />)}
        {tab === 'value' && canValue && <StockValue />}
        {tab === 'transfers' && <TransferReport />}
        {tab === 'usage' && <UsageReport />}
      </section>
    </>
  );
}

function ExportBtn({ onClick, disabled }: { onClick: (print?: boolean) => void; disabled?: boolean }) {
  const { has } = useApp();
  return <>
    <button className="btn hide-mobile" disabled={disabled} onClick={() => onClick(true)}><Printer size={16} /> In</button>
    {has('inv_report_export') && <button className="btn" disabled={disabled} onClick={() => onClick()}><Download size={16} /> <span><span className="hide-mobile">Xuất </span>Excel</span></button>}
  </>;
}

function StockMatrix() {
  const { branches, groups, today } = useApp();
  const m = useRpc<MatrixRow[]>('report_stock', {});
  const U = useUnits();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<number | ''>('');
  const [onlyAlert, setOnlyAlert] = useState(false);
  const rows = useMemo(() => {
    const n = norm(q.trim());
    return (m.data ?? []).filter(r => (!group || r.group_id === group) && (!n || norm(r.name).includes(n) || norm(r.code).includes(n))
      && (!onlyAlert || branches.some(b => { const c = r.by_branch[String(b.id)]; return c && ['below', 'out'].includes(stockLevel(c.usable, c.min)) && Number(c.min) > 0; })));
  }, [m.data, q, group, onlyAlert, branches]);
  const pg = usePaged(rows, [q, group, onlyAlert]);
  const cls = (c?: { usable: number; min: number }) => {
    if (!c) return '';
    const lv = stockLevel(c.usable, c.min);
    return lv === 'out' ? 'cell-out' : lv === 'below' ? 'cell-below' : lv === 'low' ? 'cell-low' : '';
  };
  const doExport = (print?: boolean) => (print ? printReport : exportExcel)(`Ton-kho-cac-chi-nhanh-${today}`, [
    sheet('Tồn theo chi nhánh', rows, [
      { header: 'Mã', get: r => r.code, width: 12 }, { header: 'Vật tư', get: r => r.name, width: 40 },
      { header: 'Nhóm', get: r => r.group_name, width: 22 }, { header: 'ĐVT', get: r => r.unit, width: 8 },
      ...branches.map(b => ({ header: b.name, get: (r: MatrixRow) => Number(r.by_branch[String(b.id)]?.qty ?? 0), width: 12 })),
      { header: 'Tổng', get: r => branches.reduce((s, b) => s + Number(r.by_branch[String(b.id)]?.qty ?? 0), 0), width: 10 },
      ...branches.map(b => ({ header: 'Tối thiểu ' + b.name, get: (r: MatrixRow) => Number(r.by_branch[String(b.id)]?.min ?? 0), width: 12 })),
    ]),
  ]);
  return (
    <>
      <div className="toolbar">
        <input className="input" placeholder="Tìm vật tư…" value={q} onChange={e => setQ(e.target.value)} />
        <select className="select" value={group} onChange={e => setGroup(e.target.value ? Number(e.target.value) : '')}><option value="">Tất cả nhóm</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
        <label className="check"><input type="checkbox" checked={onlyAlert} onChange={e => setOnlyAlert(e.target.checked)} /> Chỉ vật tư dưới tối thiểu</label>
        <span className="spacer" /><ExportBtn onClick={doExport} disabled={!rows.length} />
      </div>
      {m.loading ? <Loading /> : m.error ? <div className="notice danger">{m.error}</div> : !rows.length ? <Empty>Không có dữ liệu.</Empty> : (
        <><ListSm head={['Vật tư', 'Tổng tồn']} rows={pg.shown.map(r => {
          const bs = branches.filter(b => Number(r.by_branch[String(b.id)]?.qty ?? 0) > 0);
          const low = branches.filter(b => ['cell-below', 'cell-out'].includes(cls(r.by_branch[String(b.id)])) && Number(r.by_branch[String(b.id)]?.min) > 0);
          return { key: r.id, title: r.name, right: U(bs.reduce((s, b) => s + Number(r.by_branch[String(b.id)]!.qty), 0), r.id, r.unit),
            sub: <>{bs.length === 1 ? bs[0].name : `${bs.length} chi nhánh có hàng`}{low.length > 0 && <span className="text-danger"> · {low.length} nơi thiếu</span>}</>,
            more: branches.filter(b => bs.includes(b) || low.includes(b)).map(b => [b.name, <span className={low.includes(b) ? 'text-danger' : ''}>{U(r.by_branch[String(b.id)]?.qty ?? 0, r.id, r.unit)}{low.includes(b) && ' · thiếu'}</span>] as const) };
        })}><div className="table-wrap" style={{ maxHeight: '70vh' }}><table className="data matrix fixed-cols">
          <thead><tr><th style={{ width: 240 }}>Vật tư</th><th style={{ width: 64 }}>ĐVT</th>{branches.map(b => <th key={b.id} className="num" style={{ width: 84, whiteSpace: 'normal' }}>{b.name}</th>)}<th className="num" style={{ width: 80 }}>Tổng</th></tr></thead>
          <tbody>{pg.shown.map(r => (
            <tr key={r.id}><td><div className="item-name">{r.name}</div><div className="item-code">{r.code} · {r.group_name}</div></td><td className="small">{r.unit}</td>
              {branches.map(b => { const c = r.by_branch[String(b.id)]; return <td key={b.id} className={`num ${cls(c)}`} title={c ? `Còn dùng được ${U(c.usable, r.id, r.unit)} · tối thiểu ${U(c.min, r.id, r.unit)}` : ''}>{U(c?.qty, r.id, r.unit, { bare: true })}</td>; })}
              <td className="num"><b>{U(branches.reduce((s, b) => s + Number(r.by_branch[String(b.id)]?.qty ?? 0), 0), r.id, r.unit, { bare: true })}</b></td></tr>
          ))}</tbody>
        </table></div></ListSm>{pg.pager}</>
      )}
      <p className="muted small hide-mobile">Ô đỏ: dưới tối thiểu · ô vàng: sắp hết · ô xám: hết hàng. Di chuột vào ô để xem số còn dùng được và mức tối thiểu.</p>
    </>
  );
}

type ValueRow = { name: string; id: number | null; items: number; total: number; expired: number; missing: number };

/** Giá trị tồn kho = số đang tồn × giá vốn hiện tại (quyền xem giá + xem báo cáo tất cả chi nhánh) */
function StockValue() {
  const { branches, groups, today } = useApp();
  const m = useRpc<MatrixRow[]>('report_stock', {});
  const moving = useRpc<Transfer[]>('list_transfers', { status: ['shipped'] });
  const costs = useCosts();
  const U = useUnits();
  const [branch, setBranch] = useState<number | null>(null);
  const [view, setView] = useState<'item' | 'group'>('item');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<number | ''>('');
  const [noPrice, setNoPrice] = useState(false);
  const detail = useRef<HTMLHeadingElement>(null);

  // Tiền từng ô (vật tư × chi nhánh) làm tròn 1 lần, mọi tổng đều cộng từ đây nên các bảng luôn khớp nhau
  const cells = useMemo(() => (m.data ?? []).map(r => {
    const by: Record<number, { qty: number; value: number | null; expired: number }> = {};
    for (const b of branches) {
      const c = r.by_branch[String(b.id)], qty = Number(c?.qty ?? 0);
      if (qty <= 0) continue;
      by[b.id] = { qty, value: costs.line(r.id, qty).amount, expired: costs.line(r.id, Math.max(0, qty - Number(c!.usable))).amount ?? 0 };
    }
    return { r, by, price: costs.line(r.id, 1).price };
  }).filter(x => Object.keys(x.by).length > 0), [m.data, branches, costs]);

  const byBranch = useMemo<ValueRow[]>(() => branches.map(b => {
    const cs = cells.flatMap(x => x.by[b.id] ?? []);
    return { name: b.name, id: b.id, items: cs.length, total: cs.reduce((a, c) => a + (c.value ?? 0), 0), expired: cs.reduce((a, c) => a + c.expired, 0), missing: cs.filter(c => c.value == null).length };
  }), [cells, branches]);
  const all: ValueRow = { name: 'Tổng cộng', id: null, items: cells.length, total: byBranch.reduce((a, b) => a + b.total, 0), expired: byBranch.reduce((a, b) => a + b.expired, 0), missing: cells.filter(x => !x.price).length };
  const pct = (v: number) => (all.total ? `${(v / all.total * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—');

  const rows = useMemo(() => {
    const n = norm(q.trim());
    return cells.flatMap(x => {
      const cs = branch ? (x.by[branch] ? [x.by[branch]] : []) : Object.values(x.by);
      if (!cs.length || (group && x.r.group_id !== group) || (noPrice && x.price) || (n && !norm(x.r.name).includes(n) && !norm(x.r.code).includes(n))) return [];
      return [{ ...x, qty: cs.reduce((a, c) => a + c.qty, 0), value: x.price ? cs.reduce((a, c) => a + (c.value ?? 0), 0) : null }];
    }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  }, [cells, branch, q, group, noPrice]);
  const byGroup = useMemo(() => {
    const g = new Map<string, { name: string; items: number; total: number; missing: number }>();
    for (const x of cells) {
      const name = x.r.group_name ?? 'Chưa có nhóm';
      const e = g.get(name) ?? { name, items: 0, total: 0, missing: 0 };
      const own = branch ? x.by[branch] : true;
      if (own) { e.items++; if (!x.price) e.missing++; }
      for (const [b, c] of Object.entries(x.by)) if (!branch || Number(b) === branch) e.total += c.value ?? 0;
      g.set(name, e);
    }
    return [...g.values()].filter(x => x.items > 0).sort((a, b) => b.total - a.total);
  }, [cells, branch]);
  const pg = usePaged(rows, [branch, q, group, noPrice]);
  const transit = (moving.data ?? []).reduce((a, t) => { const c = costs.transfer(t); return { docs: a.docs + 1, total: a.total + (c?.total ?? 0), missing: a.missing + (c?.missing ?? 0) }; }, { docs: 0, total: 0, missing: 0 });
  const where = branches.find(b => b.id === branch)?.name ?? 'Tất cả chi nhánh';

  const doExport = (print?: boolean) => {
    const sum = sheet('Theo chi nhánh', [...byBranch, all], [
      { header: 'Chi nhánh / kho', get: x => x.name, width: 20 }, { header: 'Số vật tư còn tồn', get: x => x.items, width: 16 }, { header: 'Giá trị tồn (đ)', get: x => x.total, width: 18 },
      { header: 'Tỷ trọng', get: x => pct(x.total), width: 10 }, { header: 'Trong đó hết hạn (đ)', get: x => x.expired, width: 18 }, { header: 'Vật tư chưa có giá', get: x => x.missing, width: 18 },
    ]);
    const grp = sheet(`Theo nhóm hàng · ${where}`, byGroup, [
      { header: 'Nhóm hàng', get: x => x.name, width: 28 }, { header: 'Số vật tư', get: x => x.items, width: 10 },
      { header: 'Giá trị tồn (đ)', get: x => x.total, width: 18 }, { header: 'Vật tư chưa có giá', get: x => x.missing, width: 18 },
    ]);
    const name = `Gia-tri-ton-kho-${today}`;
    // In: chỉ 2 bảng tổng hợp; chi tiết hàng trăm vật tư thì xem trong Excel
    if (print) return printReport(name, [sum, grp]);
    return exportExcel(name, [sum, grp, sheet('Chi tiết vật tư', cells, [
      { header: 'Mã', get: x => x.r.code, width: 12 }, { header: 'Vật tư', get: x => x.r.name, width: 40 }, { header: 'Nhóm', get: x => x.r.group_name, width: 22 }, { header: 'ĐVT', get: x => x.r.unit, width: 8 },
      { header: 'Giá vốn', get: x => x.price || 'Chưa có giá', width: 18 },
      { header: 'Tổng tồn', get: x => Object.values(x.by).reduce((a, c) => a + c.qty, 0), width: 10 },
      { header: 'Tổng giá trị (đ)', get: x => (x.price ? Object.values(x.by).reduce((a, c) => a + (c.value ?? 0), 0) : ''), width: 16 },
      ...branches.map(b => ({ header: `${b.name} (đ)`, get: (x: typeof cells[number]) => (x.by[b.id] ? x.by[b.id].value ?? '' : ''), width: 15 })),
    ])]);
  };
  if (m.error) return <div className="notice danger">{m.error}</div>;
  if (m.loading || !costs.ready) return <Loading />;
  if (!cells.length) return <Empty>Chưa có hàng tồn.</Empty>;
  return (
    <>
      <div className="toolbar"><span className="muted small hide-mobile">Số đang tồn × giá vốn hiện tại trong Danh mục, ngày {fmtDate(today)}. Bấm vào một chi nhánh để xem chi tiết bên dưới.</span><span className="spacer" /><ExportBtn onClick={doExport} /></div>
      <ListSm head={['Chi nhánh / kho', 'Giá trị tồn']} rows={[all, ...byBranch].map(x => ({ key: x.id ?? 'all', on: x.id === branch, title: x.id === null ? <b>Tổng cộng</b> : x.name, onClick: () => { setBranch(x.id); detail.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
        sub: x.items ? <>{fmtQty(x.items)} vật tư{x.missing > 0 && x.missing < x.items && <span className="text-warning"> · {x.missing} chưa có giá</span>}{x.expired > 0 && <span className="text-danger"> · hết hạn {fmtMoney(x.expired)}</span>}</> : undefined,
        right: !x.items ? <span className="muted">—</span> : x.missing === x.items ? <span className="text-warning small">Chưa có giá</span> : fmtMoney(x.total) }))}><div className="table-wrap cards-sm"><table className="data">
        <thead><tr><th>Chi nhánh / kho</th><th className="num">Số vật tư còn tồn</th><th className="num">Giá trị tồn</th><th className="num">Tỷ trọng</th><th className="num">Trong đó hết hạn</th><th className="num">Chưa có giá</th></tr></thead>
        <tbody>{[all, ...byBranch].map(x => (
          <tr key={x.id ?? 'all'} className="clickable" onClick={() => { setBranch(x.id); detail.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} style={x.id === branch ? { background: 'var(--td-color-primary-soft, #e6f1fe)' } : undefined}>
            <td>{x.id === null ? <b>Tổng cộng</b> : x.name}</td><td className="num">{fmtQty(x.items)}</td><td className="num"><b>{fmtMoney(x.total)}</b></td><td className="num">{x.id === null ? '' : pct(x.total)}</td>
            <td className="num">{x.expired > 0 ? <span className="text-danger">{fmtMoney(x.expired)}</span> : <span className="muted">—</span>}</td>
            <td className="num">{x.missing > 0 ? <span className="text-warning">{x.missing} vật tư</span> : <span className="muted">—</span>}</td></tr>
        ))}</tbody>
      </table></div></ListSm>
      {all.missing > 0 && <div className="notice warning" style={{ marginTop: 10 }}>Còn <b>{all.missing} vật tư</b> đang tồn nhưng chưa có giá vốn, chưa được tính vào tổng. Nhập giá ở Danh mục → Nhập giá vốn.</div>}
      {transit.docs > 0 && <p className="muted small">Ngoài ra có {transit.docs} phiếu điều chuyển đã gửi, chưa nhận: <b>{fmtMoney(transit.total)}</b>{transit.missing > 0 && ` (còn ${transit.missing} dòng chưa có giá)`}. Hàng này đã trừ kho gửi, chưa cộng kho nhận nên không nằm trong bảng trên.</p>}

      <h3 ref={detail} style={{ fontSize: 15, margin: '18px 0 8px' }}>Chi tiết · {where}</h3>
      <div className="toolbar">
        <select className="select sm" value={view} onChange={e => setView(e.target.value as 'item' | 'group')}><option value="item">Theo vật tư</option><option value="group">Theo nhóm hàng</option></select>
        {view === 'item' && <>
          <input className="input" placeholder="Tìm vật tư…" value={q} onChange={e => setQ(e.target.value)} />
          <select className="select" value={group} onChange={e => setGroup(e.target.value ? Number(e.target.value) : '')}><option value="">Tất cả nhóm</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <label className="check"><input type="checkbox" checked={noPrice} onChange={e => setNoPrice(e.target.checked)} /> Chỉ vật tư chưa có giá</label></>}
      </div>
      {view === 'group' ? (
        <ListSm head={['Nhóm hàng', 'Giá trị tồn']} rows={byGroup.map(x => ({ key: x.name, title: x.name, sub: <>{x.items} vật tư{x.missing > 0 && x.missing < x.items && <span className="text-warning"> · {x.missing} chưa có giá</span>}</>,
          right: x.missing === x.items ? <span className="text-warning small">Chưa có giá</span> : fmtMoney(x.total) }))}><div className="table-wrap cards-sm"><table className="data">
          <thead><tr><th>Nhóm hàng</th><th className="num">Số vật tư</th><th className="num">Giá trị tồn</th><th className="num">Chưa có giá</th></tr></thead>
          <tbody>{byGroup.map(x => <tr key={x.name}><td>{x.name}</td><td className="num">{x.items}</td><td className="num"><b>{fmtMoney(x.total)}</b></td>
            <td className="num">{x.missing > 0 ? <span className="text-warning">{x.missing} vật tư</span> : <span className="muted">—</span>}</td></tr>)}</tbody>
        </table></div></ListSm>
      ) : !rows.length ? <Empty>Không có vật tư phù hợp.</Empty> : (
        <><ListSm head={['Vật tư', 'Giá trị tồn']} rows={pg.shown.map(x => ({ key: x.r.id, title: x.r.name, sub: `${U(x.qty, x.r.id, x.r.unit)}${x.price ? ` × ${x.price}` : ''}`, right: x.value == null ? <span className="text-warning small">Chưa có giá</span> : fmtMoney(x.value) }))}><div className="table-wrap cards-sm"><table className="data">
          <thead><tr><th>Vật tư</th><th>Nhóm</th><th className="num">Đang tồn</th><th className="num">Giá vốn</th><th className="num">Giá trị tồn</th></tr></thead>
          <tbody>{pg.shown.map(x => (
            <tr key={x.r.id}><td><span className="item-name">{x.r.name}</span> <span className="item-code">{x.r.code}</span></td><td className="small">{x.r.group_name}</td>
              <td className="num">{U(x.qty, x.r.id, x.r.unit)}</td><td className="num small">{x.price || '—'}</td>
              <td className="num">{x.value == null ? <span className="text-warning small">Chưa có giá</span> : <b>{fmtMoney(x.value)}</b>}</td></tr>
          ))}</tbody>
        </table></div></ListSm>{pg.pager}</>
      )}
    </>
  );
}

function OwnStock() {
  const { session, today } = useApp();
  const s = useRpc<StockRow[]>('report_stock', {});
  const name = session.profile?.branch_name;
  const pgO = usePaged(s.data ?? []);
  const doExport = (print?: boolean) => (print ? printReport : exportExcel)(`Ton-kho-${name}-${today}`, [sheet('Tồn ' + name, s.data ?? [], [
    { header: 'Mã', get: r => r.code, width: 12 }, { header: 'Vật tư', get: r => r.name, width: 40 }, { header: 'Nhóm', get: r => r.group_name, width: 22 },
    { header: 'ĐVT', get: r => r.unit, width: 8 }, { header: 'Tồn', get: r => Number(r.qty), width: 10 }, { header: 'Còn dùng được', get: r => Number(r.usable_qty), width: 14 },
    { header: 'Tối thiểu', get: r => Number(r.min_qty), width: 10 }, { header: 'Trạng thái', get: r => STOCK_LEVEL[stockLevel(r.usable_qty, r.min_qty)].label, width: 16 },
  ])]);
  return (
    <>
      <div className="toolbar"><span className="muted small">Tồn kho chi nhánh {name}</span><span className="spacer" /><ExportBtn onClick={doExport} disabled={!s.data?.length} /></div>
      {s.loading ? <Loading /> : s.error ? <div className="notice danger">{s.error}</div> : (
        <><ListSm head={['Vật tư', 'Còn dùng được']} rows={pgO.shown.map(r => ({ key: r.id, title: r.name, right: fmtUnits(r.usable_qty, r),
          sub: ['ok', 'none'].includes(stockLevel(r.usable_qty, r.min_qty)) ? undefined : <><StockBadge usable={r.usable_qty} min={r.min_qty} /> tối thiểu {fmtUnits(r.min_qty, r)}</> }))}><div className="table-wrap cards-sm"><table className="data fixed-cols">
          <thead><tr><th>Vật tư</th><th className="num" style={{ width: 110 }}>Tồn</th><th className="num" style={{ width: 130 }}>Còn dùng được</th><th className="num" style={{ width: 100 }}>Tối thiểu</th><th style={{ width: 130 }}>Trạng thái</th></tr></thead>
          <tbody>{pgO.shown.map(r => <tr key={r.id}><td><span className="item-name">{r.name}</span> <span className="item-code">{r.code}</span></td><td className="num">{fmtUnits(r.qty, r)}</td><td className="num">{fmtUnits(r.usable_qty, r, { bare: true })}</td><td className="num">{fmtUnits(r.min_qty, r, { bare: true })}</td><td><StockBadge usable={r.usable_qty} min={r.min_qty} /></td></tr>)}</tbody>
        </table></div></ListSm>{pgO.pager}</>
      )}
    </>
  );
}

function useRange(days = 30) {
  const { today } = useApp();
  const [from, setFrom] = useState(addDays(today, -days));
  const [to, setTo] = useState(today);
  const el = <div className="row date-range"><input className="input sm" type="date" value={from} onChange={e => setFrom(e.target.value)} /> → <input className="input sm" type="date" value={to} onChange={e => setTo(e.target.value)} /></div>;
  return { from, to, el };
}

function TransferReport() {
  const { has } = useApp();
  const r = useRange();
  const [branch, setBranch] = useState<number | null>(null);
  const [status, setStatus] = useState<TransferStatus | ''>('');
  const U = useUnits();
  const t = useRpc<Transfer[]>('report_transfers', { from: r.from, to: r.to, branch_id: branch });
  const costs = useCosts();
  const rows = (t.data ?? []).filter(x => !status || x.status === status);
  const flat = rows.flatMap(x => { const c = costs.transfer(x); return x.lines.map(l => ({ t: x, l, c: c?.byLine.get(l.id) })); });
  // Tổng tiền hàng theo tuyến bên chuyển → bên nhận: chỉ tính phiếu đã gửi / đã nhận
  const routes = useMemo(() => {
    const m = new Map<string, { from: string; to: string; docs: number; total: number; received: number; missing: number; est: boolean }>();
    for (const x of rows) {
      const c = x.status === 'shipped' || x.status === 'received' ? costs.transfer(x) : null;
      if (!c) continue;
      const k = `${x.from_branch_id}-${x.to_branch_id}`;
      const e = m.get(k) ?? { from: x.from_branch_name, to: x.to_branch_name, docs: 0, total: 0, received: 0, missing: 0, est: false };
      e.docs++; e.total += c.total; e.received += c.received ?? 0; e.missing += c.missing; e.est ||= c.est;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.data, status, costs]);
  const all = routes.reduce((a, x) => ({ ...a, docs: a.docs + x.docs, total: a.total + x.total, received: a.received + x.received, missing: a.missing + x.missing, est: a.est || x.est }),
    { from: 'Tổng cộng', to: '', docs: 0, total: 0, received: 0, missing: 0, est: false });
  const routeNote = (x: typeof all) => costNote(x).replace('vật tư', 'dòng');
  const pgT = usePaged(flat, [status, branch, r.from, r.to]);
  const doExport = (print?: boolean) => (print ? printReport : exportExcel)(`Lich-su-dieu-chuyen-${r.from}-${r.to}`, [...(routes.length ? [sheet('Tổng giá trị', [...routes, all], [
    { header: 'Bên chuyển (A)', get: x => x.from, width: 18 }, { header: 'Bên nhận (B)', get: x => x.to, width: 18 }, { header: 'Số phiếu', get: x => x.docs, width: 10 },
    { header: 'Giá trị đã gửi', get: x => x.total, width: 18 }, { header: 'Giá trị đã nhận', get: x => x.received, width: 18 }, { header: 'Ghi chú', get: routeNote, width: 36 },
  ])] : []), sheet('Điều chuyển', flat, [
    { header: 'Mã phiếu', get: x => x.t.code, width: 16 }, { header: 'Ngày tạo', get: x => fmtDateTime(x.t.requested_at), width: 18 },
    { header: 'Bên chuyển (A)', get: x => x.t.from_branch_name, width: 15 }, { header: 'Bên nhận (B)', get: x => x.t.to_branch_name, width: 15 },
    { header: 'Trạng thái', get: x => TRANSFER_STATUS[x.t.status].label, width: 18 },
    { header: 'Mã VT', get: x => x.l.item_code, width: 12 }, { header: 'Vật tư', get: x => x.l.item_name, width: 36 }, { header: 'ĐVT', get: x => x.l.unit, width: 8 },
    { header: 'SL yêu cầu', get: x => Number(x.l.qty_requested), width: 11 }, { header: 'SL duyệt', get: x => (x.l.qty_approved == null ? '' : Number(x.l.qty_approved)), width: 10 },
    ...(costs.canPrice ? [{ header: 'Đơn giá', get: (x: typeof flat[number]) => x.c?.price ?? '', width: 18 }, { header: 'Thành tiền', get: (x: typeof flat[number]) => x.c?.amount ?? '', width: 14 },
      { header: 'Tiền thực nhận', get: (x: typeof flat[number]) => x.c?.received ?? '', width: 14 }, { header: 'Ghi chú giá', get: (x: typeof flat[number]) => (!x.c?.qty ? '' : x.c.amount == null ? 'Chưa có giá' : x.c.est ? 'Tạm tính' : 'Đã chốt lúc gửi'), width: 16 }] : []),
    { header: 'Lô gửi', get: x => x.l.lots.map(z => `${z.lot_no}(${fmtDate(z.expiry_date)})×${z.qty}`).join('; '), width: 30 },
    { header: 'Người tạo', get: x => x.t.requested_by_name, width: 18 }, { header: 'Người duyệt', get: x => x.t.approved_by_name, width: 18 },
    { header: 'Người gửi', get: x => x.t.shipped_by_name, width: 18 }, { header: 'Ngày gửi', get: x => fmtDateTime(x.t.shipped_at), width: 18 },
    { header: 'Người nhận', get: x => x.t.received_by_name, width: 18 }, { header: 'Ngày nhận', get: x => fmtDateTime(x.t.received_at), width: 18 },
    { header: 'Ghi chú / lý do', get: x => [x.t.note, x.t.reject_reason, x.t.receive_note].filter(Boolean).join(' | '), width: 30 },
  ])]);
  return (
    <>
      <div className="toolbar">
        {r.el}
        {has('inv_report_view_all') && <BranchSelect value={branch} onChange={setBranch} includeAll="Tất cả chi nhánh" />}
        <select className="select sm hide-mobile" value={status} onChange={e => setStatus(e.target.value as TransferStatus | '')}>
          <option value="">Mọi trạng thái</option>{Object.entries(TRANSFER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <span className="spacer" /><ExportBtn onClick={doExport} disabled={!flat.length} />
      </div>
      {t.loading ? <Loading /> : t.error ? <div className="notice danger">{t.error}</div> : !flat.length ? <Empty>Không có điều chuyển trong khoảng thời gian này.</Empty> : (
        <>{routes.length > 0 && <>
          <ListSm head={['Bên chuyển → bên nhận', 'Giá trị đã gửi']} rows={[...routes, ...(routes.length > 1 ? [all] : [])].map(x => ({ key: x.from + x.to, on: x === all, title: x === all ? <b>Tổng cộng</b> : <>{x.from} → <b>{x.to}</b></>,
            sub: <>{x.docs} phiếu{routeNote(x) && ` · ${routeNote(x)}`}</>, right: x.missing && !x.total ? <span className="text-warning small">Chưa có giá</span> : fmtMoney(x.total), rightSub: x.received !== x.total ? `đã nhận ${fmtMoney(x.received)}` : undefined }))}><div className="table-wrap cards-sm" style={{ marginBottom: 6 }}><table className="data">
            <thead><tr><th>Bên chuyển (A) → Bên nhận (B)</th><th className="num">Số phiếu</th><th className="num">Giá trị đã gửi</th><th className="num">Giá trị đã nhận</th><th>Ghi chú</th></tr></thead>
            <tbody>{[...routes, ...(routes.length > 1 ? [all] : [])].map(x => { const sum = x === all; return (
              <tr key={x.from + x.to}><td>{sum ? <b>Tổng cộng</b> : <>{x.from} → <b>{x.to}</b></>}</td><td className="num">{x.docs}</td>
                <td className="num"><b>{fmtMoney(x.total)}</b></td><td className="num">{sum ? <b>{fmtMoney(x.received)}</b> : fmtMoney(x.received)}</td>
                <td className={`small ${x.missing ? 'text-warning' : 'muted'}`}>{routeNote(x) || '—'}</td></tr>); })}</tbody>
          </table></div></ListSm>
          <p className="muted small hide-mobile" style={{ marginTop: 4 }}>Chỉ tính phiếu đã gửi / đã nhận. Giá vốn chốt lúc gửi hàng; “tạm tính” là phiếu gửi trước khi có giá, đang lấy theo giá vốn hiện tại.</p>
        </>}<ListSm head={['Vật tư', 'Số lượng']} rows={pgT.shown.map(({ t: x, l, c }) => ({ key: l.id, title: l.item_name,
          sub: <>{fmtDate(x.requested_at.slice(0, 10))} · {x.from_branch_name} → {x.to_branch_name}{x.status !== 'received' && <> <Badge tone={TRANSFER_STATUS[x.status].tone}>{TRANSFER_STATUS[x.status].label}</Badge></>}</>,
          right: U(l.qty_approved ?? l.qty_requested, l.item_id, l.unit), rightSub: c?.qty && c.amount != null ? fmtMoney(c.amount) : undefined,
          more: [['Phiếu', x.code], ['Yêu cầu', U(l.qty_requested, l.item_id, l.unit)], l.qty_approved != null && ['Duyệt', U(l.qty_approved, l.item_id, l.unit)], ['Trạng thái', TRANSFER_STATUS[x.status].label], ['Hoàn tất', x.received_at || x.closed_at ? fmtDateTime(x.received_at ?? x.closed_at) : '']] }))}><div className="table-wrap cards-sm"><table className="data">
          <thead><tr><th>Phiếu</th><th>Bên chuyển (A) → Bên nhận (B)</th><th>Vật tư</th><th className="num">Yêu cầu</th><th className="num">Duyệt</th>{costs.canPrice && <th className="num">Thành tiền</th>}<th>Trạng thái</th><th>Hoàn tất</th></tr></thead>
          <tbody>{pgT.shown.map(({ t: x, l, c }) => (
            <tr key={l.id}><td className="nowrap"><b className="mono">{x.code}</b><div className="item-code">{fmtDateTime(x.requested_at)}</div></td>
              <td className="small nowrap">{x.from_branch_name} → <b>{x.to_branch_name}</b></td>
              <td><span className="item-name">{l.item_name}</span></td>
              <td className="num">{U(l.qty_requested, l.item_id, l.unit)}</td><td className="num">{l.qty_approved == null ? '—' : U(l.qty_approved, l.item_id, l.unit, { bare: true })}</td>
              {costs.canPrice && <td className="num nowrap">{!c?.qty ? '—' : c.amount == null ? <span className="text-warning small">Chưa có giá</span> : <>{fmtMoney(c.amount)}{c.est && <div className="item-code">tạm tính</div>}</>}</td>}
              <td><Badge tone={TRANSFER_STATUS[x.status].tone}>{TRANSFER_STATUS[x.status].label}</Badge></td>
              <td className="small">{x.received_at ? fmtDateTime(x.received_at) : x.closed_at ? fmtDateTime(x.closed_at) : '—'}</td></tr>
          ))}</tbody>
        </table></div></ListSm>{pgT.pager}</>
      )}
    </>
  );
}

type UsageRow = { doc_id: number; usage_date: string; branch_id: number; branch_name: string; item_id: number; item_code: string; item_name: string; unit: string; group_name: string | null; qty: number; reason: string; lots: { lot_no: string; expiry_date: string | null; qty: number }[]; note: string | null; created_by_name: string | null; unit_cost?: number | null };
type UsageCost = { name: string; docs: number; total: number; missing: number; est: boolean };

function UsageReport() {
  const { has, branches } = useApp();
  const r = useRange(30);
  const [branch, setBranch] = useState<number | null>(null);
  const isMobile = useIsMobile();
  const [view, setView] = useState<'sum' | 'detail'>('sum');
  const U = useUnits();
  const u = useRpc<UsageRow[]>('report_usage', { from: r.from, to: r.to, branch_id: branch });
  const costs = useCosts();
  const data = useMemo(() => (u.data ?? []).map(x => ({ ...x, c: costs.canPrice ? costs.line(x.item_id, Number(x.qty), x.unit_cost, x.unit) : undefined })), [u.data, costs]);
  // Chi phí xuất dùng theo chi nhánh
  const byBranch = useMemo(() => {
    const m = new Map<number, UsageCost & { ids: Set<number> }>();
    if (costs.canPrice) for (const x of data) {
      const e = m.get(x.branch_id) ?? { name: x.branch_name, docs: 0, total: 0, missing: 0, est: false, ids: new Set<number>() };
      const v = x.c!.amount;
      e.ids.add(x.doc_id); e.docs = e.ids.size;
      if (v == null) e.missing++;
      else { e.total += v; e.est ||= x.c!.est; }
      m.set(x.branch_id, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [data, costs]);
  const allCost = byBranch.reduce<UsageCost>((a, x) => ({ name: a.name, docs: a.docs + x.docs, total: a.total + x.total, missing: a.missing + x.missing, est: a.est || x.est }),
    { name: 'Tổng cộng', docs: 0, total: 0, missing: 0, est: false });
  const costRows = byBranch.length > 1 ? [...byBranch, allCost] : byBranch;
  const usageNote = (x: UsageCost) => costNote(x).replace('vật tư', 'dòng');
  const sum = useMemo(() => {
    const m = new Map<number, { item_id: number; item_code: string; item_name: string; unit: string; group_name: string | null; total: number; by: Record<number, number>; cost: number; missing: number }>();
    for (const x of data) {
      const e = m.get(x.item_id) ?? { item_id: x.item_id, item_code: x.item_code, item_name: x.item_name, unit: x.unit, group_name: x.group_name, total: 0, by: {}, cost: 0, missing: 0 };
      if (x.c?.amount == null) e.missing++; else e.cost += x.c.amount;
      e.total += Number(x.qty); e.by[x.branch_id] = (e.by[x.branch_id] ?? 0) + Number(x.qty);
      m.set(x.item_id, e);
    }
    return [...m.values()].sort((a, b) => b.cost - a.cost || b.total - a.total);
  }, [data]);
  const shownBranches = branch ? branches.filter(b => b.id === branch) : branches.filter(b => data.some(x => x.branch_id === b.id));
  const pgS = usePaged(sum, [branch, r.from, r.to]);
  const pgD = usePaged(data, [branch, r.from, r.to]);
  const doExport = (print?: boolean) => (print ? printReport : exportExcel)(`Xuat-dung-${r.from}-${r.to}`, [
    ...(costRows.length ? [sheet('Chi phí theo chi nhánh', costRows, [
      { header: 'Chi nhánh', get: x => x.name, width: 18 }, { header: 'Số phiếu', get: x => x.docs, width: 10 }, { header: 'Chi phí xuất dùng (đ)', get: x => x.total, width: 20 },
      { header: 'Ghi chú', get: usageNote, width: 34 },
    ])] : []),
    sheet('Tổng hợp', sum, [
      { header: 'Mã', get: x => x.item_code, width: 12 }, { header: 'Vật tư', get: x => x.item_name, width: 40 }, { header: 'Nhóm', get: x => x.group_name, width: 22 }, { header: 'ĐVT', get: x => x.unit, width: 8 },
      ...shownBranches.map(b => ({ header: b.name, get: (x: typeof sum[number]) => x.by[b.id] ?? 0, width: 12 })),
      { header: 'Tổng', get: x => x.total, width: 10 },
      ...(costs.canPrice ? [{ header: 'Chi phí (đ)', get: (x: typeof sum[number]) => (x.missing && !x.cost ? 'Chưa có giá' : x.cost), width: 16 }] : []),
    ]),
    sheet('Chi tiết', data, [
      { header: 'Ngày', get: x => fmtDate(x.usage_date), width: 12 }, { header: 'Chi nhánh', get: x => x.branch_name, width: 14 }, { header: 'Phiếu', get: x => x.doc_id, width: 8 },
      { header: 'Mã', get: x => x.item_code, width: 12 }, { header: 'Vật tư', get: x => x.item_name, width: 40 }, { header: 'ĐVT', get: x => x.unit, width: 8 },
      { header: 'Số lượng', get: x => Number(x.qty), width: 10 }, { header: 'Lý do', get: x => x.reason, width: 14 },
      ...(costs.canPrice ? [{ header: 'Đơn giá', get: (x: typeof data[number]) => x.c?.price ?? '', width: 18 }, { header: 'Chi phí (đ)', get: (x: typeof data[number]) => x.c?.amount ?? '', width: 14 },
        { header: 'Ghi chú giá', get: (x: typeof data[number]) => (x.c?.amount == null ? 'Chưa có giá' : x.c.est ? 'Tạm tính' : 'Đã chốt lúc ghi'), width: 16 }] : []),
      { header: 'Lô', get: x => x.lots.map(z => `${z.lot_no}×${z.qty}`).join('; '), width: 24 }, { header: 'Người ghi', get: x => x.created_by_name, width: 18 }, { header: 'Ghi chú', get: x => x.note, width: 24 },
    ]),
  ]);
  return (
    <>
      <div className="toolbar">
        {r.el}
        {has('inv_report_view_all') && <BranchSelect value={branch} onChange={setBranch} includeAll="Tất cả chi nhánh" />}
        <select className="select sm" value={view} onChange={e => setView(e.target.value as 'sum' | 'detail')}><option value="sum">{isMobile ? 'Theo vật tư' : 'Tổng hợp theo vật tư'}</option><option value="detail">{isMobile ? 'Từng dòng' : 'Chi tiết từng dòng'}</option></select>
        <span className="spacer" /><ExportBtn onClick={doExport} disabled={!data.length} />
      </div>
      {!u.loading && !u.error && costRows.length > 0 && <>
        <ListSm head={['Chi nhánh', 'Chi phí xuất dùng']} rows={costRows.map(x => ({ key: x.name, on: x === allCost, title: x === allCost ? <b>{x.name}</b> : x.name, sub: <>{x.docs} phiếu{usageNote(x) && <span className={x.missing ? 'text-warning' : ''}> · {usageNote(x)}</span>}</>, right: x.missing && !x.total ? <span className="text-warning small">Chưa có giá</span> : fmtMoney(x.total) }))}><div className="table-wrap cards-sm" style={{ marginBottom: 6 }}><table className="data">
          <thead><tr><th>Chi nhánh</th><th className="num">Số phiếu</th><th className="num">Chi phí xuất dùng</th><th>Ghi chú</th></tr></thead>
          <tbody>{costRows.map(x => (
            <tr key={x.name}><td>{x === allCost ? <b>{x.name}</b> : x.name}</td><td className="num">{x.docs}</td><td className="num"><b>{fmtMoney(x.total)}</b></td>
              <td className={`small ${x.missing ? 'text-warning' : 'muted'}`}>{usageNote(x) || '—'}</td></tr>))}</tbody>
        </table></div></ListSm>
        <p className="muted small hide-mobile" style={{ marginTop: 0 }}>Giá vốn chốt lúc ghi xuất dùng; “tạm tính” là phiếu ghi trước khi có giá, đang lấy theo giá vốn hiện tại.</p>
      </>}
      {u.loading ? <Loading /> : u.error ? <div className="notice danger">{u.error}</div> : !data.length ? <Empty>Không có dữ liệu xuất dùng.</Empty> : view === 'sum' ? (
        <><ListSm head={['Vật tư', 'Đã dùng']} rows={pgS.shown.map(x => ({ key: x.item_id, title: x.item_name, right: U(x.total, x.item_id, x.unit), rightSub: costs.canPrice && x.cost ? fmtMoney(x.cost) : undefined,
          sub: shownBranches.length > 1 ? (b => (b.length === 1 ? b[0].name : `${b.length} chi nhánh`))(shownBranches.filter(b => x.by[b.id])) : undefined,
          more: shownBranches.length > 1 ? shownBranches.filter(b => x.by[b.id]).map(b => [b.name, U(x.by[b.id], x.item_id, x.unit)] as const) : undefined }))}><div className="table-wrap cards-sm"><table className="data">
          <thead><tr><th>Vật tư</th>{shownBranches.map(b => <th key={b.id} className="num">{b.name}</th>)}<th className="num">Tổng</th>{costs.canPrice && <th className="num">Chi phí</th>}</tr></thead>
          <tbody>{pgS.shown.map(x => (
            <tr key={x.item_id}><td><span className="item-name">{x.item_name}</span> <span className="item-code">{x.unit}</span></td>
              {shownBranches.map(b => <td key={b.id} className="num">{x.by[b.id] ? U(x.by[b.id], x.item_id, x.unit, { bare: true }) : <span className="muted">·</span>}</td>)}
              <td className="num"><b>{U(x.total, x.item_id, x.unit, { bare: true })}</b></td>
              {costs.canPrice && <td className="num nowrap">{x.missing && !x.cost ? <span className="text-warning small">Chưa có giá</span> : <b>{fmtMoney(x.cost)}</b>}</td>}</tr>
          ))}</tbody>
        </table></div></ListSm>{pgS.pager}</>
      ) : (
        <><ListSm head={['Vật tư', 'Số lượng']} rows={pgD.shown.map((x, i) => ({ key: i, title: x.item_name, right: U(x.qty, x.item_id, x.unit), rightSub: x.c?.amount != null ? fmtMoney(x.c.amount) : undefined,
          sub: <>{fmtDate(x.usage_date)} · {x.branch_name}{x.reason !== 'Điều trị' && <> <Badge tone="warning">{x.reason}</Badge></>}</>,
          more: [['Phiếu', `#${x.doc_id}`], ['Lý do', x.reason], ['Người ghi', x.created_by_name], ['Lô', x.lots.filter(z => z.lot_no).map(z => `${z.lot_no}×${fmtQty(z.qty)}`).join(', ')], ['Ghi chú', x.note]] }))}><div className="table-wrap cards-sm"><table className="data">
          <thead><tr><th>Ngày</th><th>Chi nhánh</th><th>Vật tư</th><th className="num">SL</th>{costs.canPrice && <th className="num">Chi phí</th>}<th>Lý do</th><th>Lô</th><th>Người ghi</th></tr></thead>
          <tbody>{pgD.shown.map((x, i) => (
            <tr key={i}><td className="nowrap">{fmtDate(x.usage_date)}</td><td>{x.branch_name}</td><td><span className="item-name">{x.item_name}</span></td>
              <td className="num">{U(x.qty, x.item_id, x.unit)}</td>{costs.canPrice && <td className="num nowrap"><CostCell c={x.c} /></td>}<td><Badge tone={x.reason === 'Điều trị' ? 'muted' : 'warning'}>{x.reason}</Badge></td>
              <td className="small mono">{x.lots.map(z => `${z.lot_no || '—'}×${fmtQty(z.qty)}`).join(', ')}</td><td className="small">{x.created_by_name}</td></tr>
          ))}</tbody>
        </table></div></ListSm>{pgD.pager}</>
      )}
    </>
  );
}
