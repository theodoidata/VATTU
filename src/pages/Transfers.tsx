import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Send, Check, X, PackageCheck, Truck, Lightbulb, Download, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { esc, printPage } from '../lib/print';
import { useApp, type AppCtx } from '../lib/app-context';
import { Badge, Empty, Field, ItemPicker, ItemQtyInput, Loading, UnitCell, useIsMobile, Modal, PageHeader, ReasonModal, DeleteDocButton, useAction, useRpc, usePaged, useUnits } from '../components/ui';
import { ListSm } from '../components/mobile-list';
import { CostCell, CostTotal, costNote, useCosts } from '../components/cost';
import { TRANSFER_STATUS, fmtDate, fmtDateTime, fmtMoney, fmtQty, fmtUnits, hasPack } from '../lib/format';
import type { Item, MatrixRow, StockRow, Transfer, TransferLine } from '../lib/types';
import { handoff } from '../lib/handoff';
import { exportExcel, sheet } from '../lib/excel';

/** Phiếu đang chờ chính người dùng này làm bước tiếp theo */
export function transferNeedsMe(t: Transfer, ctx: Pick<AppCtx, 'has' | 'session' | 'branchId'>) {
  const mine = (b: number) => ctx.session.profile?.branch_id === b || (ctx.has('inv_all_branches') && b === ctx.branchId);
  if (t.status === 'pending') return mine(t.from_branch_id) && ctx.has('inv_transfer_approve');
  if (t.status === 'approved') return mine(t.from_branch_id) && ctx.has('inv_transfer_ship');
  if (t.status === 'shipped') return mine(t.to_branch_id) && ctx.has('inv_transfer_receive');
  return false;
}

/** Phiếu đã gửi đủ 3 ngày mà bên nhận chưa xác nhận → số ngày đã chờ; còn lại = 0 */
export function lateDays(t: Transfer) {
  if (t.status !== 'shipped' || !t.shipped_at) return 0;
  const d = Math.floor((Date.now() - Date.parse(t.shipped_at)) / 86400000);
  return d >= 3 ? d : 0;
}

type Tab = 'todo' | 'in' | 'out' | 'all' | 'buy';

export default function TransfersPage() {
  const app = useApp();
  const { branchId, branches, has, canAct } = app;
  const U = useUnits();
  const costs = useCosts();
  const isMobile = useIsMobile();
  const branch = branches.find(b => b.id === branchId);
  const list = useRpc<Transfer[]>('list_transfers', { limit: 300 });
  const [tab, setTab] = useState<Tab>('todo');
  const [creating, setCreating] = useState(() => { const c = Boolean(handoff.transferDraft || handoff.openCreate); handoff.openCreate = undefined; return c; });
  const [openId, setOpenId] = useState<number | null>(() => { const id = handoff.openTransferId ?? null; handoff.openTransferId = undefined; return id; });
  const [pushing, setPushing] = useState(false);

  // Phiếu chậm nhận lên đầu (chờ lâu nhất trước), còn lại giữ thứ tự mới nhất trước
  const all = useMemo(() => [...(list.data ?? [])].sort((a, b) => lateDays(b) - lateDays(a)), [list.data]);
  const groups = useMemo(() => ({
    todo: all.filter(t => transferNeedsMe(t, app)),
    in: all.filter(t => t.to_branch_id === branchId),
    out: all.filter(t => t.from_branch_id === branchId),
    all,
  }), [all, app, branchId]);
  const rows = tab === 'buy' ? [] : groups[tab];
  // Tab "Cần mua": cho chi nhánh cấp hàng (thường là Kho tổng) biết phải nhập thêm bao nhiêu từ NCC
  const canBuy = canAct(branchId) && (has('inv_transfer_approve') || has('inv_receipt_create'));
  const open = all.find(t => t.id === openId) ?? null;
  const pg = usePaged(rows, [tab, branchId]);

  return (
    <>
      <PageHeader title="Điều chuyển vật tư"
        description={<>Hàng đi từ <b>bên chuyển (A)</b> → <b>bên nhận (B)</b>. Quy trình: B tạo yêu cầu → A duyệt → A xác nhận <b>đã gửi</b> (trừ kho A) → B xác nhận <b>đã nhận</b> (cộng kho B). A cũng có thể <b>cấp hàng chủ động</b> không cần B xin.</>}
        actions={<>
          {has('inv_transfer_ship') && canAct(branchId) && <button className="btn" onClick={() => setPushing(true)}><Truck size={16} /> {branch?.name} cấp hàng đi</button>}
          {has('inv_transfer_request') && canAct(branchId) && <button className="btn btn-primary hide-mobile" onClick={() => setCreating(true)}><Plus size={16} /> Tạo yêu cầu cho {branch?.name}</button>}
        </>} />
      <section className="panel">
        <div className="tabs">
          {([['todo', isMobile ? 'Cần xử lý' : 'Cần tôi xử lý'], ['in', isMobile ? 'Xin hàng' : `${branch?.name} xin hàng`], ['out', isMobile ? 'Cấp hàng' : `${branch?.name} cấp hàng`], ['all', 'Tất cả'],
             ...(canBuy ? [['buy', 'Cần mua']] as const : [])] as const).map(([k, l]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}{k === 'todo' && groups.todo.length > 0 && <em>{groups.todo.length}</em>}</button>
          ))}
        </div>
        {tab === 'buy' ? <BuyList branchId={branchId} branchName={branch?.name ?? ''} onOpen={setOpenId} /> : list.loading ? <Loading /> : list.error ? <div className="notice danger">{list.error}</div> : rows.length === 0 ? <Empty>Không có phiếu điều chuyển.</Empty> : (
          <><ListSm rows={pg.shown.map(t => {
            const c = costs.canPrice ? costs.transfer(t) : null;
            return { key: t.id, onClick: () => setOpenId(t.id), title: <>{t.from_branch_name} → <b>{t.to_branch_name}</b></>,
              sub: <>{t.code} · {t.lines.length} vật tư{tab !== 'todo' && transferNeedsMe(t, app) && <> <Badge tone="danger">Cần bạn xử lý</Badge></>}{lateDays(t) > 0 && <> <Badge tone="danger">Chậm nhận {lateDays(t)} ngày</Badge></>}{t.has_shortage && <> <Badge tone="danger">Nhận thiếu</Badge></>}{t.awaiting_stock && <> <Badge tone="warning">Chờ hàng về</Badge></>}</>,
              right: <Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label.split(' · ').pop()!.replace(/^c/, 'C')}</Badge>, rightSub: c && c.total > 0 ? fmtMoney(c.total) : undefined };
          })}><div className="table-wrap cards-sm"><table className="data">
            <thead><tr><th>Mã phiếu</th><th>Bên chuyển (A)</th><th>Bên nhận (B)</th><th>Vật tư</th>{costs.canPrice && <th className="num">Giá trị</th>}<th>Trạng thái</th><th>Ngày tạo</th><th>Người tạo</th></tr></thead>
            <tbody>{pg.shown.map(t => (
              <tr key={t.id} className="clickable" onClick={() => setOpenId(t.id)}>
                <td className="nowrap"><b className="mono">{t.code}</b>{transferNeedsMe(t, app) && <div><Badge tone="danger">Cần bạn xử lý</Badge></div>}</td>
                <td>{t.from_branch_name}</td><td>{t.to_branch_name}</td>
                <td className="small">{t.lines.slice(0, 2).map(l => `${l.item_name} ×${U(l.qty_approved ?? l.qty_requested, l.item_id, l.unit)}`).join('; ')}{t.lines.length > 2 && ` … +${t.lines.length - 2}`}</td>
                {costs.canPrice && <td className="num nowrap">{(() => {
                  const c = costs.transfer(t);
                  if (!c || (!c.total && c.missing)) return <span className="muted small">{c ? 'Chưa có giá' : '—'}</span>;
                  return <><b>{fmtMoney(c.total)}</b>{c.missing > 0 ? <div className="item-code text-warning">thiếu {c.missing} giá</div> : c.est && <div className="item-code">tạm tính</div>}</>;
                })()}</td>}
                <td><Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</Badge>
                  {t.kind === 'push' && <div><Badge tone="info">Cấp chủ động</Badge></div>}{t.has_shortage && <div><Badge tone="danger">Nhận thiếu</Badge></div>}
                  {lateDays(t) > 0 && <div><Badge tone="danger">Chậm nhận {lateDays(t)} ngày</Badge></div>}
                  {t.awaiting_stock && <div><Badge tone="warning">Chờ hàng về</Badge></div>}</td>
                <td className="small nowrap">{fmtDateTime(t.requested_at)}</td><td className="small">{t.requested_by_name}</td>
              </tr>
            ))}</tbody>
          </table></div></ListSm>{pg.pager}</>
        )}
      </section>
      {creating && <CreateModal onClose={() => { handoff.transferDraft = undefined; setCreating(false); }} onCreated={id => { setCreating(false); setOpenId(id); setTab('in'); }} />}
      {pushing && <PushModal onClose={() => setPushing(false)} onCreated={id => { setPushing(false); setOpenId(id); setTab('out'); }} />}
      {open && <DetailModal t={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** Tổng hợp các phiếu xin hàng đang chờ gửi từ chi nhánh này → số cần mua thêm từ NCC */
function BuyList({ branchId, branchName, onOpen }: { branchId: number; branchName: string; onOpen: (id: number) => void }) {
  const { today, has } = useApp();
  const U = useUnits();
  const open = useRpc<Transfer[]>('list_transfers', { status: ['pending', 'approved'], branch_id: branchId });
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(() => {
    const m = new Map<number, { item_id: number; code: string; name: string; unit: string; total: number; usable: number;
      by: Map<string, number>; docs: { id: number; code: string }[] }>();
    for (const t of open.data ?? []) {
      if (t.from_branch_id !== branchId) continue;
      for (const l of t.lines) {
        const q = Number(l.qty_approved ?? l.qty_requested);
        const e = m.get(l.item_id) ?? { item_id: l.item_id, code: l.item_code, name: l.item_name, unit: l.unit, total: 0,
          usable: Number(l.src_usable ?? 0), by: new Map<string, number>(), docs: [] as { id: number; code: string }[] };
        e.total += q; e.by.set(t.to_branch_name, (e.by.get(t.to_branch_name) ?? 0) + q);
        if (!e.docs.some(d => d.id === t.id)) e.docs.push({ id: t.id, code: t.code });
        m.set(l.item_id, e);
      }
    }
    return [...m.values()].map(e => ({ ...e, need: Math.max(0, e.total - e.usable) }))
      .sort((a, b) => b.need - a.need || a.name.localeCompare(b.name, 'vi'));
  }, [open.data, branchId]);
  const shown = showAll ? rows : rows.filter(r => r.need > 0);
  const pg = usePaged(shown, [branchId, showAll]);
  const doExport = () => exportExcel(`Can-mua-${branchName}-${today}`, [sheet('Cần mua', shown, [
    { header: 'Mã', get: r => r.code, width: 12 }, { header: 'Vật tư', get: r => r.name, width: 40 }, { header: 'ĐVT', get: r => r.unit, width: 8 },
    { header: 'Các chi nhánh xin', get: r => [...r.by].map(([b, q]) => `${b}: ${U(q, r.item_id, r.unit)}`).join('; '), width: 40 },
    { header: 'Tổng xin', get: r => r.total, width: 10 }, { header: 'Kho còn dùng được', get: r => r.usable, width: 16 },
    { header: 'Cần mua', get: r => r.need, width: 10 }, { header: 'Cần mua (hộp + lẻ)', get: r => U(r.need, r.item_id, r.unit), width: 18 },
  ])]);
  return (<>
    <div className="toolbar">
      <span className="small muted">Cộng các phiếu xin hàng <b>đang chờ duyệt / chờ gửi</b> từ {branchName}, trừ đi số {branchName} còn dùng được.</span>
      <span className="spacer" />
      <label className="check"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> Hiện cả vật tư đủ hàng</label>
      {has('inv_report_export') && <button className="btn" disabled={!shown.length} onClick={doExport}><Download size={16} /> Xuất Excel</button>}
    </div>
    {open.loading ? <Loading /> : open.error ? <div className="notice danger">{open.error}</div> : !shown.length
      ? <Empty>{rows.length ? `${branchName} đủ hàng cho tất cả phiếu đang chờ.` : `Không có phiếu nào đang xin hàng từ ${branchName}.`}</Empty> : (
      <><ListSm head={['Vật tư', 'Cần mua']} rows={pg.shown.map(r => ({ key: r.item_id, title: r.name, sub: `Xin ${U(r.total, r.item_id, r.unit)} · còn ${U(r.usable, r.item_id, r.unit)}`,
        right: r.need > 0 ? <span className="text-danger">{U(r.need, r.item_id, r.unit)}</span> : <span className="muted">Đủ</span>,
        more: [...[...r.by].map(([b, q]) => [b, U(q, r.item_id, r.unit)] as const), ['Phiếu', <>{r.docs.map(d => <button key={d.id} className="link-btn mono" style={{ marginLeft: 8, minHeight: 32 }} onClick={() => onOpen(d.id)}>{d.code}</button>)}</>]] }))}><div className="table-wrap cards-sm"><table className="data fixed-cols">
        <thead><tr><th>Vật tư</th><th style={{ width: '30%' }}>Các chi nhánh xin</th><th className="num" style={{ width: 110 }}>Tổng xin</th>
          <th className="num" style={{ width: 120 }}>{branchName} còn</th><th className="num" style={{ width: 120 }}>Cần mua</th><th style={{ width: 150 }}>Phiếu</th></tr></thead>
        <tbody>{pg.shown.map(r => (
          <tr key={r.item_id}>
            <td><span className="item-name">{r.name}</span> <span className="item-code">{r.code}</span></td>
            <td className="small">{[...r.by].map(([b, q]) => <div key={b}>{b}: <b>{U(q, r.item_id, r.unit)}</b></div>)}</td>
            <td className="num">{U(r.total, r.item_id, r.unit)}</td>
            <td className="num">{r.usable > 0 ? U(r.usable, r.item_id, r.unit) : <span className="text-danger">0</span>}</td>
            <td className="num">{r.need > 0 ? <b className="text-danger">{U(r.need, r.item_id, r.unit)}</b> : <span className="muted">Đủ</span>}</td>
            <td className="small">{r.docs.map(d => <button key={d.id} className="link-btn mono nowrap" style={{ marginRight: 6 }} onClick={() => onOpen(d.id)}>{d.code}</button>)}</td>
          </tr>))}</tbody>
      </table></div></ListSm>{pg.pager}</>
    )}
    <p className="muted small">Sau khi hàng NCC về: ghi <b>Nhập kho</b> cho {branchName}, rồi mở từng phiếu để <b>Duyệt → Gửi hàng</b>. Nhãn “Chờ hàng về” trên phiếu tự mất khi đủ hàng.</p>
  </>);
}

type Line = { key: number; item_id: number | null; qty: string; src: number | null; manual: boolean };
let seq = 1;

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number | null) => void }) {
  const { branchId, branches, canViewAll } = useApp();
  const U = useUnits();
  const costs = useCosts();
  const items = useRpc<Item[]>('list_items');
  const matrix = useRpc<MatrixRow[]>(canViewAll ? 'get_stock_matrix' : null);
  const [draft] = useState(() => { const d = handoff.transferDraft; handoff.transferDraft = undefined; return d; });
  const draftFrom = draft?.from_branch_id && draft.from_branch_id !== branchId ? draft.from_branch_id : null;
  const [lines, setLines] = useState<Line[]>(() => draft?.items.length
    ? draft.items.map(x => ({ key: seq++, item_id: x.item_id, qty: String(x.qty), src: draftFrom, manual: Boolean(draftFrom) }))
    : [{ key: seq++, item_id: null, qty: '', src: null, manual: false }]);
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  const isMobile = useIsMobile();
  const [step, setStep] = useState(1);
  const others = branches.filter(b => b.id !== branchId);
  const mx = useMemo(() => new Map((matrix.data ?? []).map(r => [r.id, r])), [matrix.data]);
  // Ô không có trong ma trận = chi nhánh đó tồn 0 (máy chủ bỏ ô trống để đỡ tốn dữ liệu)
  const cell = (itemId: number | null, b: number) => (itemId ? mx.get(itemId)?.by_branch[String(b)] : undefined) ?? { qty: 0, usable: 0, min: 0 };

  // Tự chọn chi nhánh cấp cho từng dòng: đủ hàng và còn dư nhiều nhất sau khi cấp (dòng người dùng tự chọn thì giữ nguyên)
  // Mặc định xin từ Kho tổng (kho phân phối của BGĐ); muốn xin chi nhánh khác thì chọn lại
  const khoTong = others.find(b => /^kho tổng/i.test(b.name))?.id ?? null;
  const bestFor = (l: Line): number | null => {
    if (!l.item_id) return null;
    if (khoTong) return khoTong;
    if (!matrix.data) return null;
    const need = Number(l.qty) || 0;
    const scored = others.map(b => { const c = cell(l.item_id, b.id); return { id: b.id, usable: Number(c.usable), spare: Number(c.usable) - Number(c.min) }; })
      .filter(x => x.usable > 0)
      .sort((a, b) => Number(b.usable >= need) - Number(a.usable >= need) || b.spare - a.spare || b.usable - a.usable);
    return scored[0]?.id ?? null;
  };
  useEffect(() => {
    if (!matrix.data && !khoTong) return;
    setLines(ls => { let changed = false; const n = ls.map(l => { if (l.manual) return l; const b = bestFor(l); if (b === l.src) return l; changed = true; return { ...l, src: b }; }); return changed ? n : ls; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrix.data, lines.map(l => `${l.item_id}:${l.qty}`).join('|')]);

  const set = (key: number, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const valid = lines.filter(l => l.item_id && Number(l.qty) > 0);
  const noSrc = valid.filter(l => !l.src);
  const reqCost = costs.sum(valid.map(l => costs.line(l.item_id, Number(l.qty))));
  const short = canViewAll ? valid.filter(l => l.src && Number(cell(l.item_id, l.src).usable) < Number(l.qty)) : [];
  const bySrc = useMemo(() => {
    const m = new Map<number, Line[]>();
    for (const l of valid) if (l.src) m.set(l.src, [...(m.get(l.src) ?? []), l]);
    return [...m.entries()];
  }, [valid]);
  const nameOf = (id: number) => branches.find(b => b.id === id)?.name ?? '';

  async function submit() {
    let lastId: number | null = null, ok = 0;
    for (const [src, ls] of bySrc) {
      const last = ok === bySrc.length - 1;
      const r = await run<Transfer>('create_transfer', { to_branch_id: branchId, from_branch_id: src, note, lines: ls.map(l => ({ item_id: l.item_id, qty: Number(l.qty) })) },
        last ? (bySrc.length > 1 ? `Đã gửi ${bySrc.length} phiếu yêu cầu điều chuyển` : 'Đã gửi yêu cầu điều chuyển') : undefined);
      if (!r) break;
      ok++; lastId = r.id;
      setLines(cur => cur.filter(l => !ls.some(x => x.key === l.key))); // phiếu đã gửi thì bỏ khỏi bảng, lỗi giữa chừng không bị gửi trùng
    }
    if (ok === bySrc.length) onCreated(bySrc.length === 1 ? lastId : null);
  }
  const activeItems = (items.data ?? []).filter(i => i.active);

  // ---------- Điện thoại: chia thành 3 bước ----------
  if (isMobile) {
    const addLine = () => setLines(ls => [...ls, { key: seq++, item_id: null, qty: '', src: null, manual: false }]);
    const srcOptions = (l: Line) => others.map(b => ({ b, u: Number(cell(l.item_id, b.id).usable) }))
      .sort((x, y) => Number(y.b.id === khoTong) - Number(x.b.id === khoTong) || y.u - x.u); // Kho tổng luôn đứng đầu
    const title = ['', 'Chọn vật tư cần xin', 'Xin từ chi nhánh nào', 'Xác nhận gửi'][step];
    return (
      <Modal title={<span className="guide-title"><small>XIN HÀNG VỀ {nameOf(branchId).toUpperCase()} · BƯỚC {step}/3</small>{title}</span>} onClose={onClose} footer={<>
        {step > 1 ? <button className="btn" onClick={() => setStep(step - 1)}><ChevronLeft size={16} /> Quay lại</button> : <button className="btn" onClick={onClose}>Đóng</button>}
        <span className="spacer" />
        {step === 1 && <button className="btn btn-primary" disabled={!valid.length} onClick={() => setStep(2)}>Tiếp ({valid.length} vật tư) <ChevronRight size={16} /></button>}
        {step === 2 && <button className="btn btn-primary" disabled={noSrc.length > 0} onClick={() => setStep(3)}>Tiếp <ChevronRight size={16} /></button>}
        {step === 3 && <button className="btn btn-primary" disabled={busy || !valid.length || noSrc.length > 0} onClick={submit}><Send size={16} /> Gửi {bySrc.length > 1 ? `${bySrc.length} phiếu` : 'yêu cầu'}</button>}
      </>}>
        <div className="wiz-steps">{[1, 2, 3].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}</div>

        {step === 1 && <>
          {lines.map((l, idx) => {
            const it = l.item_id ? items.data?.find(i => i.id === l.item_id) : undefined;
            return (
              <div key={l.key} className="wiz-card">
                <div className="wiz-card-head wiz-line">
                  <div><ItemPicker items={activeItems} value={l.item_id} placeholder={`Tìm vật tư ${idx + 1}…`}
                    onChange={id => set(l.key, { item_id: id, manual: false })} exclude={lines.filter(x => x.key !== l.key).map(x => x.item_id!).filter(Boolean)} /></div>
                  {l.item_id ? <span className="wiz-qty"><ItemQtyInput itemId={l.item_id} unit={it?.unit} value={l.qty} onChange={v => set(l.key, { qty: v })} />
                    {!hasPack(it) && <span className="qp-u">{it?.unit}</span>}</span> : <span className="wiz-qty"><input className="input sm num" disabled placeholder="SL" aria-label="Số lượng" /><span className="qp-u" /></span>}
                  <button className="btn btn-ghost btn-sm icon-only" aria-label="Xóa dòng"
                    onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [{ key: seq++, item_id: null, qty: '', src: null, manual: false }])}><Trash2 size={15} /></button>
                </div>
              </div>
            );
          })}
          <button className="btn btn-sm" onClick={addLine}><Plus size={14} /> Thêm vật tư</button>
        </>}

        {step === 2 && valid.map(l => {
          const it = items.data?.find(i => i.id === l.item_id);
          return (
            <div key={l.key} className="wiz-card">
              <div><b>{it?.name}</b> <span className="small muted">· cần {U(l.qty, l.item_id, it?.unit)}</span></div>
              {canViewAll ? (
                <div className="wiz-src">{srcOptions(l).map(({ b, u }) => (
                  <button key={b.id} className={l.src === b.id ? 'on' : ''} onClick={() => set(l.key, { src: b.id, manual: true })}>
                    <span>{l.src === b.id ? '● ' : '○ '}{b.name}</span>
                    <span className={u >= Number(l.qty) ? 'text-success' : u > 0 ? '' : 'muted'}>{u > 0 ? `còn ${U(u, l.item_id, it?.unit)}` : 'hết hàng'}</span>
                  </button>))}
                </div>
              ) : (
                <select className="select" value={l.src ?? ''} onChange={e => set(l.key, { src: e.target.value ? Number(e.target.value) : null, manual: true })}>
                  <option value="">— Chọn chi nhánh cấp —</option>{others.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
            </div>
          );
        })}

        {step === 3 && <>
          {bySrc.map(([src, ls], i) => (
            <div key={src} className="wiz-sum">
              <b>Phiếu {i + 1} · xin từ {nameOf(src)}</b>
              <ul>{ls.map(l => {
                const it = items.data?.find(x => x.id === l.item_id);
                const lack = canViewAll && Number(cell(l.item_id, src).usable) < Number(l.qty);
                return <li key={l.key}>{it?.name}: <b>{U(l.qty, l.item_id, it?.unit)}</b>{lack && <span className="text-warning"> · chờ hàng về</span>}</li>;
              })}</ul>
            </div>))}
          {costs.canPrice && <p className="small" style={{ marginTop: 0 }}><CostTotal c={reqCost} /></p>}
          {short.length > 0 && <p className="small text-warning" style={{ marginTop: 0 }}>Có {short.length} vật tư chi nhánh cấp chưa đủ hàng — phiếu vẫn gửi được, sẽ chờ hàng về.</p>}
          <Field label="Ghi chú / lý do"><textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: cần gấp cho ca implant thứ 7" /></Field>
        </>}
      </Modal>
    );
  }

  return (
    <Modal size="xwide" title={`Yêu cầu điều chuyển về ${nameOf(branchId)}`} onClose={onClose} footer={<>
      <div className="foot-summary small">
        {bySrc.length > 0 ? <>Sẽ gửi <b>{bySrc.length} phiếu</b>: {bySrc.map(([src, ls]) => `${nameOf(src)} (${ls.length} vật tư)`).join(' · ')}</> : <span className="muted">Chọn vật tư và nhập số lượng cần xin.</span>}
        {costs.canPrice && valid.length > 0 && <div><CostTotal c={reqCost} /></div>}
        {noSrc.length > 0 && <div className="text-danger">{noSrc.length} dòng chưa chọn chi nhánh cấp.</div>}
        {short.length > 0 && <div className="text-warning">{short.length} dòng chi nhánh cấp không đủ hàng, nên chọn chi nhánh khác.</div>}
      </div>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" disabled={busy || !valid.length || noSrc.length > 0} onClick={submit}><Send size={16} /> Gửi yêu cầu</button>
    </>}>
      <div className="table-wrap"><table className="data lines-table transfer-lines">
        <thead><tr>
          <th style={{ minWidth: 200 }}>Vật tư cần</th><th className="num" style={{ width: 110 }}>Số lượng</th><th style={{ width: 96 }}>Đơn vị</th>{costs.canPrice && <th className="num" style={{ width: 120 }}>Thành tiền</th>}
          <th style={{ width: 130 }}>Xin từ chi nhánh</th><th style={{ width: 40 }} />
          {canViewAll && others.map(b => <th key={b.id} className="num br-col" title={`Còn dùng được ở ${b.name}`}>{b.name}</th>)}
        </tr></thead>
        <tbody>{lines.map(l => {
          const it = activeItems.find(i => i.id === l.item_id);
          return (
            <tr key={l.key}>
              <td><ItemPicker items={activeItems} value={l.item_id} onChange={id => set(l.key, { item_id: id, manual: false })} exclude={lines.filter(x => x.key !== l.key).map(x => x.item_id!).filter(Boolean)} /></td>
              <td className="num"><ItemQtyInput itemId={l.item_id} unit={it?.unit} value={l.qty} onChange={v => set(l.key, { qty: v })} /></td>
              <td><UnitCell itemId={l.item_id} unit={it?.unit} /></td>
              {costs.canPrice && <td className="num"><CostCell c={l.item_id ? costs.line(l.item_id, Number(l.qty), null, it?.unit) : undefined} /></td>}
              <td><select className="select sm" style={{ width: '100%' }} value={l.src ?? ''} onChange={e => set(l.key, { src: e.target.value ? Number(e.target.value) : null, manual: true })}>
                <option value="">— Chọn —</option>{others.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></td>
              <td><button className="btn btn-ghost btn-sm icon-only" onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [{ key: seq++, item_id: null, qty: '', src: null, manual: false }])} aria-label="Xóa dòng"><Trash2 size={15} /></button></td>
              {canViewAll && others.map(b => {
                const c = cell(l.item_id, b.id), u = Number(c.usable);
                const enough = u > 0 && u >= Number(l.qty || 0);
                const picked = l.src === b.id;
                return <td key={b.id} className={`num br-col${picked ? ' picked' : ''}${l.item_id && u > 0 ? ' pickable' : ''}`}
                  title={l.item_id ? `${b.name}: còn dùng được ${U(u, l.item_id)}${Number(c.min) ? ` · tối thiểu ${U(c.min, l.item_id)}` : ''}${u > 0 ? ' — bấm để xin từ đây' : ''}` : ''}
                  onClick={() => { if (l.item_id && u > 0) set(l.key, { src: b.id, manual: true }); }}>
                  {!l.item_id ? '' : u > 0 ? <span style={{ color: enough ? 'var(--td-success)' : undefined, fontWeight: enough ? 700 : 400 }}>{fmtQty(u)}</span> : <span className="muted">0</span>}
                </td>;
              })}
            </tr>
          );
        })}</tbody>
      </table></div>
      <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setLines(ls => [...ls, { key: seq++, item_id: null, qty: '', src: null, manual: false }])}><Plus size={14} /> Thêm vật tư</button>
      {canViewAll && <p className="muted small" style={{ marginBottom: 0 }}><Lightbulb size={13} style={{ verticalAlign: -2 }} /> Số trong bảng là lượng <b>còn dùng được</b> ở từng chi nhánh (0 = hết hàng), <b style={{ color: 'var(--td-success)' }}>xanh</b> là đủ số lượng cần.
        Mặc định xin từ <b>Kho tổng</b>; muốn xin chi nhánh khác thì bấm vào ô số của chi nhánh đó hoặc chọn lại ở cột "Xin từ chi nhánh". Vật tư xin từ nhiều chi nhánh sẽ tự tách thành nhiều phiếu.</p>}
      <div style={{ marginTop: 12 }}>
        <Field label="Ghi chú / lý do"><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: cần gấp cho ca implant thứ 7" /></Field>
      </div>
    </Modal>
  );
}

type PushLine = { key: number; item_id: number | null; qty: string };

/** Chi nhánh đang xem (A) chủ động cấp hàng cho chi nhánh khác: trừ kho ngay, bên nhận chỉ cần xác nhận */
function PushModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const { branchId, branches } = useApp();
  const costs = useCosts();
  // Lấy cả danh mục: vật tư hết hàng vẫn tìm thấy (hiện "hết hàng"), chỉ không gửi được
  const stock = useRpc<StockRow[]>('get_stock', { branch_id: branchId, all: true });
  const [to, setTo] = useState<number | ''>('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<PushLine[]>([{ key: seq++, item_id: null, qty: '' }]);
  const { run, busy } = useAction();
  const others = branches.filter(b => b.id !== branchId);
  const byId = useMemo(() => new Map((stock.data ?? []).map(r => [r.id, r])), [stock.data]);
  const pickItems = useMemo(() => [...(stock.data ?? [])]
    .sort((a, b) => Number(Number(b.usable_qty) > 0) - Number(Number(a.usable_qty) > 0))
    .map(r => ({
      id: r.id, code: r.code, name: r.name, unit: r.unit, group_name: r.group_name,
      extra: Number(r.usable_qty) > 0 ? <span>còn {fmtUnits(r.usable_qty, r)}</span> : <span style={{ color: 'var(--td-danger, #dc2626)' }}>hết hàng</span>,
    })), [stock.data]);
  const set = (key: number, patch: Partial<PushLine>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const valid = lines.filter(l => l.item_id && Number(l.qty) > 0);
  const over = valid.filter(l => Number(l.qty) > Number(byId.get(l.item_id!)?.usable_qty ?? 0));
  const pushCost = costs.sum(valid.map(l => costs.line(l.item_id, Number(l.qty))));
  const fromName = branches.find(b => b.id === branchId)?.name;
  const isMobile = useIsMobile();
  const [step, setStep] = useState(1);
  async function submit() {
    const r = await run<Transfer>('push_transfer', { from_branch_id: branchId, to_branch_id: to, note, lines: valid.map(l => ({ item_id: l.item_id, qty: Number(l.qty) })) },
      `Đã gửi hàng, kho ${fromName} đã được trừ`);
    if (r) onCreated(r.id);
  }
  const emptyText = 'Không tìm thấy vật tư trong danh mục';
  if (isMobile) return (
    <Modal onClose={onClose} title={<span className="guide-title"><small>{(fromName ?? '').toUpperCase()} CẤP HÀNG ĐI · BƯỚC {step}/2</small>{step === 1 ? 'Gửi đến & vật tư' : 'Xác nhận gửi hàng'}</span>}
      footer={<>
        {step > 1 ? <button className="btn" onClick={() => setStep(1)}><ChevronLeft size={16} /> Quay lại</button> : <button className="btn" onClick={onClose}>Đóng</button>}
        <span className="spacer" />
        {step === 1 ? <button className="btn btn-primary" disabled={!valid.length || !to || over.length > 0} onClick={() => setStep(2)}>Tiếp ({valid.length} vật tư) <ChevronRight size={16} /></button>
          : <button className="btn btn-primary" disabled={busy || !valid.length || !to || over.length > 0} onClick={submit}><Truck size={16} /> Gửi hàng</button>}
      </>}>
      <div className="wiz-steps">{[1, 2].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}</div>
      {step === 1 && <>
        <Field label="Gửi đến chi nhánh">
          <select className="select" value={to} onChange={e => setTo(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— Chọn chi nhánh nhận —</option>{others.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <div style={{ height: 10 }} />
        {stock.loading ? <Loading /> : lines.map((l, idx) => {
          const r = l.item_id ? byId.get(l.item_id) : undefined;
          const bad = Boolean(r && Number(l.qty) > Number(r.usable_qty));
          return (
            <div key={l.key} className="wiz-card">
              <div className="wiz-card-head wiz-line">
                <div><ItemPicker items={pickItems} value={l.item_id} placeholder={`Tìm vật tư ${idx + 1}…`} emptyText={emptyText}
                  onChange={id => set(l.key, { item_id: id })} exclude={lines.filter(x => x.key !== l.key).map(x => x.item_id!).filter(Boolean)} /></div>
                {r ? <span className="wiz-qty"><ItemQtyInput itemId={l.item_id} unit={r.unit} value={l.qty} onChange={v => set(l.key, { qty: v })} bad={bad} />
                  {!hasPack(r) && <span className="qp-u">{r.unit}</span>}</span>
                  : <span className="wiz-qty"><input className="input sm num" disabled placeholder="SL" aria-label="Số lượng" /><span className="qp-u" /></span>}
                <button className="btn btn-ghost btn-sm icon-only" aria-label="Xóa dòng" onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [{ key: seq++, item_id: null, qty: '' }])}><Trash2 size={15} /></button>
              </div>
              {r && <span className={`small ${bad ? 'text-danger' : 'muted'}`}>{Number(r.usable_qty) > 0 ? <>{bad ? 'Vượt tồn — ' : ''}còn {fmtUnits(r.usable_qty, r)}</> : 'Hết hàng — cần nhập kho trước'}</span>}
            </div>
          );
        })}
        <button className="btn btn-sm" onClick={() => setLines(ls => [...ls, { key: seq++, item_id: null, qty: '' }])}><Plus size={14} /> Thêm vật tư</button>
      </>}
      {step === 2 && <>
        <div className="wiz-sum"><b>Gửi đến {branches.find(b => b.id === to)?.name}</b>
          <ul>{valid.map(l => { const r = byId.get(l.item_id!); return <li key={l.key}>{r?.name}: <b>{fmtUnits(l.qty, r)}</b></li>; })}</ul>
          {costs.canPrice && <CostTotal c={pushCost} />}</div>
        <Field label="Ghi chú"><textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: bổ sung định kỳ tháng 11" /></Field>
        <p className="muted small" style={{ marginBottom: 0 }}>Bấm “Gửi hàng” là kho {fromName} bị trừ ngay. Chi nhánh nhận kiểm hàng rồi bấm “Đã nhận”.</p>
      </>}
    </Modal>
  );
  return (
    <Modal size="wide" title={`${fromName} cấp hàng chủ động`} onClose={onClose} footer={<>
      <div className="foot-summary small">
        {over.length > 0 ? <span className="text-danger">{over.length} dòng vượt số còn dùng được.</span>
          : valid.length > 0 && to ? <>Gửi <b>{valid.length} vật tư</b> đến <b>{branches.find(b => b.id === to)?.name}</b>, kho {fromName} bị trừ ngay.</> : <span className="muted">Chọn chi nhánh nhận và vật tư cần gửi.</span>}
        {costs.canPrice && valid.length > 0 && <div><CostTotal c={pushCost} /></div>}
      </div>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" disabled={busy || !valid.length || !to || over.length > 0} onClick={submit}><Truck size={16} /> Gửi hàng</button>
    </>}>
      <div className="form-grid" style={{ marginBottom: 12 }}>
        <Field label="Gửi đến chi nhánh">
          <select className="select" value={to} onChange={e => setTo(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— Chọn chi nhánh nhận —</option>{others.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Ghi chú"><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: bổ sung định kỳ tháng 11" /></Field>
      </div>
      {stock.loading ? <Loading /> : (
        <div className="table-wrap cards-sm"><table className="data lines-table">
          <thead><tr><th style={{ minWidth: 260 }}>Vật tư gửi đi</th><th className="num" style={{ width: 150 }}>Số lượng</th><th style={{ width: 100 }}>Đơn vị</th><th className="num" style={{ width: 140 }}>Còn dùng được</th>{costs.canPrice && <th className="num" style={{ width: 130 }}>Thành tiền</th>}<th style={{ width: 40 }} /></tr></thead>
          <tbody>{lines.map(l => {
            const r = l.item_id ? byId.get(l.item_id) : undefined;
            const bad = r && Number(l.qty) > Number(r.usable_qty);
            return (
              <tr key={l.key}>
                <td><ItemPicker items={pickItems} value={l.item_id} emptyText={emptyText} onChange={id => set(l.key, { item_id: id })} exclude={lines.filter(x => x.key !== l.key).map(x => x.item_id!).filter(Boolean)} /></td>
                <td className="num"><ItemQtyInput itemId={l.item_id} unit={r?.unit} value={l.qty} onChange={v => set(l.key, { qty: v })} bad={Boolean(bad)} /></td>
                <td><UnitCell itemId={l.item_id} unit={r?.unit} /></td>
                <td className="num">{r ? (Number(r.usable_qty) > 0 ? <span className={bad ? 'text-danger' : ''}>{fmtUnits(r.usable_qty, r)}</span> : <span className="text-danger">Hết hàng</span>) : ''}</td>
                {costs.canPrice && <td className="num"><CostCell c={l.item_id ? costs.line(l.item_id, Number(l.qty), null, r?.unit) : undefined} /></td>}
                <td><button className="btn btn-ghost btn-sm icon-only" onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [{ key: seq++, item_id: null, qty: '' }])} aria-label="Xóa dòng"><Trash2 size={15} /></button></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setLines(ls => [...ls, { key: seq++, item_id: null, qty: '' }])}><Plus size={14} /> Thêm vật tư</button>
      <p className="muted small" style={{ marginBottom: 0 }}>Bấm “Gửi hàng” là kho {fromName} bị trừ ngay (lô hết hạn sớm nhất trước). Chi nhánh nhận kiểm hàng rồi bấm “Đã nhận”, nếu thiếu thì nhập số thực nhận.</p>
    </Modal>
  );
}

/** B xác nhận nhận hàng: nhập số thực nhận từng dòng, thiếu thì bắt buộc ghi lý do */
function ReceiveModal({ t, busy, onClose, onConfirm }: { t: Transfer; busy: boolean; onClose: () => void; onConfirm: (lines: { line_id: number; qty_received: number }[], note: string, short: boolean) => void }) {
  const U = useUnits();
  const shipped = (l: TransferLine) => l.lots.reduce((s, x) => s + Number(x.qty), 0);
  const sent = t.lines.filter(l => shipped(l) > 0);
  const [got, setGot] = useState<Record<number, string>>(() => Object.fromEntries(sent.map(l => [l.id, String(shipped(l))])));
  const [note, setNote] = useState('');
  const rows = sent.map(l => { const s = shipped(l), g = got[l.id] === '' ? NaN : Number(got[l.id]); return { l, s, g, bad: !(g >= 0 && g <= s), short: g >= 0 && g < s ? s - g : 0 }; });
  const anyBad = rows.some(r => r.bad), shortRows = rows.filter(r => r.short > 0);
  return (
    <Modal size="wide" title="Xác nhận đã nhận hàng" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Quay lại</button>
      <button className={`btn ${shortRows.length ? 'btn-danger' : 'btn-success'}`} disabled={busy || anyBad || (shortRows.length > 0 && !note.trim())}
        onClick={() => onConfirm(rows.map(r => ({ line_id: r.l.id, qty_received: r.g })), note.trim(), shortRows.length > 0)}>
        <PackageCheck size={16} /> {shortRows.length ? `Xác nhận nhận thiếu ${shortRows.length} vật tư` : 'Đã nhận đủ hàng'}
      </button>
    </>}>
      <p className="small muted" style={{ marginTop: 0 }}>Kiểm đếm hàng thực tế. Đủ thì giữ nguyên số; thiếu thì sửa <b>Thực nhận</b>. Kho {t.to_branch_name} chỉ được cộng đúng số thực nhận, phần thiếu được ghi lại để BGĐ xử lý.</p>
      <ListSm head={['Vật tư', 'Thực nhận']} rows={rows.map(({ l, s, bad, short }) => ({ key: l.id, title: l.item_name, sub: <>Đã gửi {U(s, l.item_id, l.unit)}{short > 0 && <b className="text-danger"> · thiếu {U(short, l.item_id, l.unit)}</b>}</>,
        action: <ItemQtyInput itemId={l.item_id} unit={l.unit} value={got[l.id]} max={s} onChange={v => setGot(g => ({ ...g, [l.id]: v }))} bad={bad} showUnit /> }))}><div className="table-wrap cards-sm"><table className="data">
        <thead><tr><th>Vật tư</th><th className="num" style={{ width: 120 }}>Đã gửi</th><th className="num" style={{ width: 150 }}>Thực nhận</th><th style={{ width: 100 }}>Đơn vị</th><th className="num" style={{ width: 100 }}>Thiếu</th></tr></thead>
        <tbody>{rows.map(({ l, s, bad, short }) => (
          <tr key={l.id}>
            <td><span className="item-name">{l.item_name}</span> <span className="item-code">{l.item_code}</span></td>
            <td className="num">{U(s, l.item_id, l.unit)}</td>
            <td className="num"><ItemQtyInput itemId={l.item_id} unit={l.unit} value={got[l.id]} max={s} onChange={v => setGot(g => ({ ...g, [l.id]: v }))} bad={bad} /></td>
            <td><UnitCell itemId={l.item_id} unit={l.unit} /></td>
            <td className="num">{short > 0 ? <b className="text-danger">{U(short, l.item_id, l.unit)}</b> : <span className="muted">0</span>}</td>
          </tr>
        ))}</tbody>
      </table></div></ListSm>
      <div style={{ marginTop: 12 }}>
        <Field label={shortRows.length ? 'Lý do thiếu / tình trạng (bắt buộc)' : 'Ghi chú (không bắt buộc)'}>
          <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder={shortRows.length ? 'VD: thiếu 1 hộp, bên gửi đóng nhầm / rơi vỡ khi vận chuyển' : ''} />
        </Field>
      </div>
    </Modal>
  );
}

function DetailModal({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const app = useApp();
  const { has, session } = app;
  const U = useUnits();
  const { run, busy } = useAction();
  const [approveQty, setApproveQty] = useState<Record<number, string>>(() => Object.fromEntries(t.lines.map(l => [l.id, String(l.qty_approved ?? l.qty_requested)])));
  const [ask, setAsk] = useState<null | 'reject' | 'cancel' | 'receive'>(null);
  const mine = (b: number) => session.profile?.branch_id === b || has('inv_all_branches');
  const act = async (action: string, extra: Record<string, unknown> = {}, msg = 'Đã cập nhật phiếu') => {
    const r = await run('transfer_action', { id: t.id, action, ...extra }, msg);
    if (r) setAsk(null);
  };
  const s = t.status;
  const steps = t.kind === 'push' ? [
    { label: '1. A cấp chủ động', who: t.requested_by_name, at: t.requested_at, done: true },
    { label: '2. A đã gửi', who: t.shipped_by_name, at: t.shipped_at, done: ['shipped', 'received'].includes(s) },
    { label: '3. B đã nhận', who: t.received_by_name, at: t.received_at, done: s === 'received' },
  ] : [
    { label: '1. B tạo yêu cầu', who: t.requested_by_name, at: t.requested_at, done: true },
    { label: '2. A duyệt', who: t.approved_by_name, at: t.approved_at, done: ['approved', 'shipped', 'received'].includes(s) },
    { label: '3. A đã gửi', who: t.shipped_by_name, at: t.shipped_at, done: ['shipped', 'received'].includes(s) },
    { label: '4. B đã nhận', who: t.received_by_name, at: t.received_at, done: s === 'received' },
  ];
  const currentIdx = steps.findIndex(x => !x.done);
  const bad = s === 'rejected' || s === 'cancelled';
  const approving = s === 'pending' && has('inv_transfer_approve') && mine(t.from_branch_id);
  const costs = useCosts();
  const cost = costs.transfer(t, approving ? l => Number(approveQty[l.id] || 0) : undefined);
  // Người duyệt (bên A) bổ sung vật tư vào phiếu ngay khi duyệt
  const [adds, setAdds] = useState<PushLine[]>([]);
  const fromStock = useRpc<StockRow[]>(approving ? 'get_stock' : null, { branch_id: t.from_branch_id });
  const addItems = useMemo(() => (fromStock.data ?? []).filter(r => Number(r.usable_qty) > 0 && !t.lines.some(l => l.item_id === r.id))
    .map(r => ({ id: r.id, code: r.code, name: r.name, unit: r.unit, group_name: r.group_name, extra: <span>còn {fmtUnits(r.usable_qty, r)}</span> })), [fromStock.data, t.lines]);
  const setAdd = (key: number, patch: Partial<PushLine>) => setAdds(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const addReady = adds.filter(a => a.item_id && Number(a.qty) > 0);
  const addOver = (a: PushLine) => a.item_id != null && Number(a.qty) > Number(fromStock.data?.find(r => r.id === a.item_id)?.usable_qty ?? 0);
  const addPending = adds.some(a => a.item_id ? !(Number(a.qty) > 0) : a.qty !== '');
  const doPrint = () => {
    const pc = costs.transfer(t);   // in theo số đã lưu trên phiếu; người không có quyền xem giá thì in không có tiền
    const money = (v: number | null | undefined) => (v == null ? '' : esc(fmtMoney(v)));
    const rec = s === 'received';
    const rows = t.lines.map((l, i) => `<tr><td class="num">${i + 1}</td><td>${esc(l.item_code)}</td><td>${esc(l.item_name)}</td>
      <td class="num">${esc(U(l.qty_requested, l.item_id, l.unit))}</td><td class="num">${l.qty_approved == null ? '' : esc(U(l.qty_approved, l.item_id, l.unit))}</td>
      ${rec ? `<td class="num">${esc(U(l.qty_received ?? l.qty_approved, l.item_id, l.unit))}</td>` : ''}
      <td>${esc(l.lots.map(x => `${x.lot_no || '—'}${x.expiry_date ? ' (HSD ' + fmtDate(x.expiry_date) + ')' : ''} ×${U(x.qty, l.item_id, l.unit)}`).join('; '))}</td>
      ${pc ? `<td class="num">${esc(pc.byLine.get(l.id)?.price)}</td><td class="num">${money(pc.byLine.get(l.id)?.amount)}</td>` : ''}</tr>`).join('');
    const span = rec ? 8 : 7;
    const foot = !pc ? '' : `<tfoot><tr><td colspan="${span}" class="num">Tổng giá trị ${rec || s === 'shipped' ? 'đã gửi' : ''}</td><td class="num">${money(pc.total)}</td></tr>${pc.short ? `<tr><td colspan="${span}" class="num">Giá trị thực nhận</td><td class="num">${money(pc.received)}</td></tr>` : ''}</tfoot>`;
    printPage({
      title: 'Phiếu điều chuyển vật tư', subtitle: `Số ${t.code} · ngày ${fmtDate(t.requested_at)}`, branch: t.from_branch_name,
      meta: [
        ['Bên chuyển (A)', t.from_branch_name], ['Bên nhận (B)', t.to_branch_name],
        ['Loại', t.kind === 'push' ? 'Cấp hàng chủ động' : 'Yêu cầu điều chuyển'], ['Trạng thái', TRANSFER_STATUS[s].label],
        ['Người tạo', `${t.requested_by_name ?? ''} · ${fmtDateTime(t.requested_at)}`], ['Người duyệt', t.approved_by_name ? `${t.approved_by_name} · ${fmtDateTime(t.approved_at)}` : null],
        ['Người gửi', t.shipped_by_name ? `${t.shipped_by_name} · ${fmtDateTime(t.shipped_at)}` : null], ['Người nhận', t.received_by_name ? `${t.received_by_name} · ${fmtDateTime(t.received_at)}` : null],
        ...(t.note ? [['Ghi chú', t.note] as [string, string]] : []),
      ],
      body: `<table><thead><tr><th class="num">STT</th><th>Mã</th><th>Vật tư</th><th class="num">${t.kind === 'push' ? 'Cấp' : 'Yêu cầu'}</th><th class="num">Duyệt cấp</th>${rec ? '<th class="num">Thực nhận</th>' : ''}<th>Lô đã gửi</th>${pc ? '<th class="num">Đơn giá</th><th class="num">Thành tiền</th>' : ''}</tr></thead><tbody>${rows}</tbody>${foot}</table>`
        + (pc && costNote(pc) ? `<p>Giá trị: ${esc(costNote(pc))}.</p>` : '')
        + (t.receive_note ? `<p>Ghi chú khi nhận: ${esc(t.receive_note)}</p>` : ''),
      signatures: ['Người lập phiếu', `Bên chuyển (${t.from_branch_name})`, `Bên nhận (${t.to_branch_name})`],
    });
  };

  return (
    <Modal size="wide" onClose={onClose} title={<>{t.code} <Badge tone={TRANSFER_STATUS[s].tone}>{TRANSFER_STATUS[s].label}</Badge>{lateDays(t) > 0 && <> <Badge tone="danger">Chậm nhận {lateDays(t)} ngày</Badge></>}{t.awaiting_stock && <> <Badge tone="warning">Chờ hàng về</Badge></>}</>} footer={<>
      {(s === 'pending' || s === 'approved') && has('inv_transfer_request') && mine(t.to_branch_id) && <button className="btn btn-danger" disabled={busy} onClick={() => setAsk('cancel')}>Hủy yêu cầu</button>}
      {(s === 'pending' || s === 'approved') && has('inv_transfer_approve') && mine(t.from_branch_id) && <button className="btn btn-danger" disabled={busy} onClick={() => setAsk('reject')}><X size={16} /> Từ chối</button>}
      <DeleteDocButton type="transfer" id={t.id} label={`phiếu ${t.code}`} onDone={onClose} />
      <span className="spacer" />
      <button className="btn" onClick={doPrint}><Printer size={16} /> In phiếu</button>
      <button className="btn" onClick={onClose}>Đóng</button>
      {s === 'pending' && has('inv_transfer_approve') && mine(t.from_branch_id) &&
        <button className="btn btn-primary" disabled={busy || addPending} title={addPending ? 'Dòng bổ sung chưa nhập đủ vật tư / số lượng' : undefined} onClick={() => act('approve', { lines: t.lines.map(l => ({ line_id: l.id, qty_approved: Number(approveQty[l.id] || 0) })), add_lines: addReady.map(a => ({ item_id: a.item_id, qty: Number(a.qty) })) }, addReady.length ? `Đã duyệt yêu cầu, bổ sung ${addReady.length} vật tư` : 'Đã duyệt yêu cầu')}><Check size={16} /> Duyệt{addReady.length ? ` (+${addReady.length} vật tư)` : ''}</button>}
      {s === 'approved' && has('inv_transfer_ship') && mine(t.from_branch_id) &&
        <button className="btn btn-primary" disabled={busy} onClick={() => act('ship', {}, `Đã gửi hàng — kho ${t.from_branch_name} đã được trừ`)}><Truck size={16} /> Xác nhận đã gửi hàng</button>}
      {s === 'shipped' && has('inv_transfer_receive') && mine(t.to_branch_id) &&
        <button className="btn btn-success" disabled={busy} onClick={() => setAsk('receive')}><PackageCheck size={16} /> Xác nhận đã nhận hàng</button>}
    </>}>
      <div className="row small" style={{ marginBottom: 10 }}>
        {t.kind === 'push' ? <span><b>{t.from_branch_name}</b> (A) chủ động cấp hàng cho <b>{t.to_branch_name}</b> (B)</span>
          : <span><b>{t.from_branch_name}</b> (A) chuyển cho <b>{t.to_branch_name}</b> (B), theo yêu cầu của {t.to_branch_name}</span>}
        {t.note && <span className="muted">· {t.note}</span>}
      </div>
      <div className="steps">{steps.map((x, i) => (
        <div key={i} className={`step ${x.done ? 'done' : bad ? '' : i === currentIdx ? 'current' : ''}`}>
          <b>{x.label}</b>{x.done ? <>{x.who}<br />{fmtDateTime(x.at)}</> : bad ? '—' : i === currentIdx ? 'Đang chờ' : ''}
        </div>
      ))}</div>
      {bad && <div className="notice danger">{s === 'rejected' ? 'Bị từ chối' : 'Đã hủy'} bởi {t.closed_by_name} lúc {fmtDateTime(t.closed_at)}{t.reject_reason ? `: ${t.reject_reason}` : ''}</div>}
      {t.receive_note && <div className={`notice${t.has_shortage ? ' danger' : ''}`}>Ghi chú khi nhận: {t.receive_note}</div>}
      <ListSm rows={t.lines.map(l => {
        const editing = s === 'pending' && has('inv_transfer_approve') && mine(t.from_branch_id);
        const shown = s === 'received' ? l.qty_received ?? l.qty_approved : l.qty_approved ?? l.qty_requested;
        const lack = s === 'received' && l.qty_received != null ? Number(l.qty_approved ?? 0) - Number(l.qty_received) : 0;
        const c = cost?.byLine.get(l.id);
        const cut = l.qty_approved != null && Number(l.qty_approved) !== Number(l.qty_requested);
        return { key: l.id, title: l.item_name,
          sub: editing ? `Yêu cầu ${U(l.qty_requested, l.item_id, l.unit)}` : cut || lack > 0 ? <>{cut && `Yêu cầu ${U(l.qty_requested, l.item_id, l.unit)}`}{lack > 0 && <b className="text-danger"> Thiếu {U(lack, l.item_id, l.unit)}</b>}</> : undefined,
          right: editing ? undefined : U(shown, l.item_id, l.unit), rightSub: c?.amount != null ? fmtMoney(c.amount) : undefined,
          more: l.lots.some(x => x.lot_no || x.expiry_date) ? l.lots.map((x, i) => [x.lot_no ? `Lô ${x.lot_no}` : `Lô ${i + 1}`, `${U(x.qty, l.item_id, l.unit)}${x.expiry_date ? ` · HSD ${fmtDate(x.expiry_date)}` : ''}`] as const) : undefined,
          action: editing && <ItemQtyInput itemId={l.item_id} unit={l.unit} value={approveQty[l.id]} onChange={v => setApproveQty(q => ({ ...q, [l.id]: v }))} showUnit /> };
      })}><div className="table-wrap cards-sm"><table className="data">
        <thead><tr><th>Vật tư</th><th className="num">{t.kind === 'push' ? 'Cấp' : 'Yêu cầu'}</th><th className="num">Duyệt cấp</th><th>Lô đã gửi</th>{s === 'received' && <th className="num">Thực nhận</th>}{cost && <th className="num">Thành tiền</th>}</tr></thead>
        <tbody>{t.lines.map(l => (
          <tr key={l.id}>
            <td><span className="item-name">{l.item_name}</span> <span className="item-code">{l.item_code}</span></td>
            <td className="num">{U(l.qty_requested, l.item_id, l.unit)}</td>
            <td className="num">{s === 'pending' && has('inv_transfer_approve') && mine(t.from_branch_id)
              ? <ItemQtyInput itemId={l.item_id} unit={l.unit} value={approveQty[l.id]} onChange={v => setApproveQty(q => ({ ...q, [l.id]: v }))} showUnit />
              : l.qty_approved == null ? '—' : U(l.qty_approved, l.item_id, l.unit)}</td>
            <td className="small mono">{l.lots.length ? l.lots.map(x => `${x.lot_no || '—'} (HSD ${fmtDate(x.expiry_date)}) ×${U(x.qty, l.item_id, l.unit)}`).join('; ') : '—'}</td>
            {s === 'received' && <td className="num">{l.qty_received == null || Number(l.qty_received) >= Number(l.qty_approved ?? 0)
              ? U(l.qty_received ?? l.qty_approved, l.item_id, l.unit)
              : <b className="text-danger">{U(l.qty_received, l.item_id, l.unit)} (thiếu {U(Number(l.qty_approved) - Number(l.qty_received), l.item_id, l.unit)})</b>}</td>}
            {cost && <td className="num"><CostCell c={cost.byLine.get(l.id)} /></td>}
          </tr>
        ))}</tbody>
      </table></div></ListSm>
      {cost && <div style={{ textAlign: 'right', marginTop: 10 }}>
        <CostTotal c={cost} label={s === 'shipped' || s === 'received' ? 'Tổng giá trị đã gửi' : 'Tổng giá trị'} />
        {cost.short && <div>Giá trị thực nhận: <b>{fmtMoney(cost.received)}</b> <span className="text-danger">(thiếu {fmtMoney(cost.total - (cost.received ?? 0))})</span></div>}
      </div>}
      {approving && <div style={{ marginTop: 10 }}>
        {adds.length > 0 && <div className="stack-sm" style={{ display: 'grid', gap: 6 }}>
          <b className="small">Bên cấp bổ sung thêm</b>
          {adds.map(a => (
            <div key={a.key} className="row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0 }}><ItemPicker items={addItems} value={a.item_id} placeholder="Tìm vật tư bổ sung…" emptyText={`Không có vật tư còn hàng ở ${t.from_branch_name}`}
                exclude={adds.filter(x => x.key !== a.key).map(x => x.item_id!).filter(Boolean)} onChange={id => setAdd(a.key, { item_id: id })} /></div>
              <ItemQtyInput itemId={a.item_id} value={a.qty} onChange={v => setAdd(a.key, { qty: v })} bad={addOver(a)} showUnit />
              <button className="btn btn-ghost btn-sm icon-only" aria-label="Bỏ dòng bổ sung" onClick={() => setAdds(ls => ls.filter(x => x.key !== a.key))}><Trash2 size={15} /></button>
            </div>))}
        </div>}
        <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => setAdds(ls => [...ls, { key: seq++, item_id: null, qty: '' }])}><Plus size={14} /> Bổ sung vật tư vào phiếu</button>
      </div>}
      {s === 'pending' && has('inv_transfer_approve') && mine(t.from_branch_id) && <p className="muted small">Có thể sửa số lượng duyệt (nhập 0 nếu không cấp vật tư đó). Hệ thống kiểm tra kho {t.from_branch_name} còn đủ hàng còn hạn.</p>}
      {s === 'approved' && <p className="muted small">Khi bấm “Đã gửi”, hệ thống tự trừ kho {t.from_branch_name} theo lô hết hạn sớm nhất trước, và lô/hạn dùng sẽ được chuyển nguyên sang {t.to_branch_name}.</p>}

      {ask === 'reject' && <ReasonModal title="Từ chối yêu cầu" label="Lý do từ chối" confirmText="Từ chối" tone="danger" busy={busy} onClose={() => setAsk(null)} onConfirm={r => act('reject', { reason: r }, 'Đã từ chối yêu cầu')} />}
      {ask === 'cancel' && <ReasonModal title="Hủy yêu cầu" label="Lý do (không bắt buộc)" required={false} confirmText="Hủy yêu cầu" tone="danger" busy={busy} onClose={() => setAsk(null)} onConfirm={r => act('cancel', { reason: r }, 'Đã hủy yêu cầu')} />}
      {ask === 'receive' && <ReceiveModal t={t} busy={busy} onClose={() => setAsk(null)}
        onConfirm={(lines, note, short) => act('receive', { lines, reason: note },
          short ? `Đã nhận thiếu, kho ${t.to_branch_name} được cộng theo số thực nhận` : `Đã nhận hàng, kho ${t.to_branch_name} đã được cộng`)} />}
    </Modal>
  );
}
