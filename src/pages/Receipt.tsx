import { useMemo, useState } from 'react';
import { Plus, Trash2, Save, Pencil, Clock, X, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { esc, printPage } from '../lib/print';
import { useApp } from '../lib/app-context';
import { Badge, Empty, Field, ItemPicker, Loading, Modal, MoneyInput, PageHeader, QtyInput, ReasonModal, UnitCell, UnitInput, readDraft, useAction, useFormDraft, usePrices, useRpc, usePaged, useUnits, useIsMobile } from '../components/ui';
import { ListSm } from '../components/mobile-list';
import { addDays, fmtDate, fmtDateTime, fmtMoney, fmtQty, fmtUnits, hasPack } from '../lib/format';
import type { Item, ItemPrice, ReceiptDoc } from '../lib/types';

type Line = { key: number; item_id: number | null; qty: string; unit_mode: 'base' | 'purchase'; lot_no: string; expiry_date: string;
  /** Đơn giá (VNĐ) theo đơn vị priceUnit() — vật tư có quy đổi thì tính theo đơn vị lớn (hộp) */
  price?: string;
  /** Vật tư mới gõ tay (chưa có trong danh mục) — tạo khi lưu phiếu */
  new_name?: string; new_unit?: string; new_group?: number | '' };
const isNew = (l: Line) => l.new_name !== undefined;
const startNew = (name: string): Partial<Line> => ({ item_id: null, new_name: name, new_unit: 'cái', new_group: '', unit_mode: 'base', price: '' });
const clearNew: Partial<Line> = { new_name: undefined, new_unit: undefined, new_group: undefined, item_id: null };

/** Ô tên + nhóm cho vật tư mới gõ tay */
function NewItemFields({ l, set }: { l: Line; set: (p: Partial<Line>) => void }) {
  const { groups } = useApp();
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
        <input className="input sm" style={{ flex: 1, minWidth: 0 }} value={l.new_name} onChange={e => set({ new_name: e.target.value })} placeholder="Tên vật tư mới" />
        <Badge tone="info">Mới</Badge>
        <button className="btn btn-ghost btn-sm icon-only" title="Bỏ, chọn vật tư có sẵn" aria-label="Bỏ vật tư mới" onClick={() => set(clearNew)}><X size={14} /></button>
      </div>
      <select className="select sm" style={l.new_group ? undefined : { borderColor: 'var(--td-danger)' }} aria-label="Nhóm (bắt buộc)" value={l.new_group ?? ''} onChange={e => set({ new_group: e.target.value ? Number(e.target.value) : '' })}>
        <option value="">— Chọn nhóm (bắt buộc) —</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </div>
  );
}
let seq = 1;
const newLine = (): Line => ({ key: seq++, item_id: null, qty: '', unit_mode: 'purchase', lot_no: '', expiry_date: '', price: '' });
/** Số lượng của dòng quy ra đơn vị nhỏ (dòng cũ có thể đang ghi theo đơn vị nhập) */
const baseQty = (l: Line, it?: Item) => Number(l.qty || 0) * (l.unit_mode === 'purchase' && it?.purchase_unit ? Number(it.purchase_factor) : 1);
/** Đơn vị tính giá của dòng */
const priceUnit = (l: Line, it?: Item) => !it ? (l.new_unit ?? '') : hasPack(it) ? it.purchase_unit! : l.unit_mode === 'purchase' && it.purchase_unit ? it.purchase_unit : it.unit;
/** Số lượng theo đơn vị tính giá */
const priceQty = (l: Line, it?: Item) => !it ? Number(l.qty || 0) : hasPack(it) ? baseQty(l, it) / Number(it.purchase_factor) : Number(l.qty || 0);
const lineAmount = (l: Line, it?: Item) => (l.price ? Math.round(priceQty(l, it) * Number(l.price)) : 0);

/** Giá lần nhập trước, quy về đơn vị tính giá của dòng ('' = chưa có) */
const lastPrice = (it: Item | undefined, prices: Record<string, ItemPrice> | null) => {
  const p = it && prices?.[it.id];
  return p ? String(Math.round(Number(p.base_price) * (hasPack(it) ? Number(it.purchase_factor) : 1))) : '';
};
/** Dòng nhắc dưới ô giá: giá đang theo lần trước hay đã khác */
function LastPriceHint({ l, it, prices }: { l: Line; it?: Item; prices: Record<string, ItemPrice> | null }) {
  const last = lastPrice(it, prices);
  if (!it || !last) return null;
  const d = fmtDate(prices![it.id].receipt_date);
  return <div className="item-code" title={`Giá vốn gần nhất, ngày ${d}`}>{l.price === last ? `Giá lần trước ${d}` : `Lần trước: ${fmtMoney(Number(last))}`}</div>;
}

type Head = { date: string; supplier: string; source: string; note: string };
type FormDraft = Head & { lines: Line[] };

export default function ReceiptPage() {
  const { branchId, branches, today, canAct } = useApp();
  const branch = branches.find(b => b.id === branchId);
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const docs = useRpc<ReceiptDoc[]>('list_receipts', { branch_id: branchId, from, to });
  return (
    <>
      <PageHeader title={`Nhập kho · ${branch?.name ?? ''}`}
        description="Dùng cho hàng từ bên ngoài (nhà cung cấp, mua về). Hàng chuyển giữa các chi nhánh / Kho tổng dùng Điều chuyển." />
      {!canAct(branchId) ? <div className="notice warning">Bạn chỉ được nhập kho cho chi nhánh của mình.</div> : <ReceiptForm key={branchId} />}
      <ReceiptHistory docs={docs} from={from} to={to} setFrom={setFrom} setTo={setTo} />
    </>
  );
}

/** Bảng dòng vật tư dùng chung cho phiếu mới và sửa phiếu */
function LinesEditor({ lines, setLines, date, allowNew }: { lines: Line[]; setLines: (f: (ls: Line[]) => Line[]) => void; date: string; allowNew?: boolean }) {
  const { has } = useApp();
  const items = useRpc<Item[]>('list_items');
  const { run } = useAction();
  const prices = usePrices();
  const active = useMemo(() => (items.data ?? []).filter(i => i.active), [items.data]);
  const byId = useMemo(() => new Map(active.map(i => [i.id, i])), [active]);
  const canUnit = has('inv_catalog_manage');
  const set = (key: number, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  return (<>
    <div className="table-wrap stack-sm"><table className="data lines-table">
      <thead><tr><th style={{ minWidth: 240 }}>Vật tư</th><th className="num" style={{ width: 170 }}>Số lượng</th><th style={{ width: 110 }}>Đơn vị</th>
        <th style={{ width: 160 }}>Đơn giá</th><th style={{ width: 140 }}>Hạn sử dụng</th><th className="num" style={{ width: 110 }}>Thành tiền</th><th style={{ width: 40 }} /></tr></thead>
      <tbody>{lines.map(l => {
        const it = l.item_id ? byId.get(l.item_id) : undefined;
        const base = it ? baseQty(l, it) : 0;
        const pack = hasPack(it);
        const need = it?.track_lot;
        return (
          <tr key={l.key}>
            <td>{isNew(l) ? <NewItemFields l={l} set={p => set(l.key, p)} /> : <ItemPicker items={active} value={l.item_id} onCreate={allowNew ? name => set(l.key, startNew(name)) : undefined}
                onChange={id => set(l.key, { ...clearNew, item_id: id, price: lastPrice(byId.get(id), prices), unit_mode: byId.get(id)?.purchase_unit ? 'purchase' : 'base' })} />}
              {(need || l.lot_no) && <input className="input sm" style={{ width: '100%', marginTop: 4, borderColor: need && !l.lot_no.trim() && l.qty ? 'var(--td-danger)' : undefined }}
                value={l.lot_no} onChange={e => set(l.key, { lot_no: e.target.value })} placeholder={need ? 'Số lô (bắt buộc)' : 'Số lô'} />}</td>
            <td className="num">{pack
              // Vật tư có quy đổi: 2 ô [hộp] [sợi], lưu thành tổng số sợi
              ? <QtyInput value={l.qty === '' ? '' : String(base)} onChange={v => set(l.key, { qty: v, unit_mode: 'base' })} unit={it} />
              : <input className="input sm" type="number" min={0} step="any" style={{ width: 80, textAlign: 'right' }} value={l.qty} onChange={e => set(l.key, { qty: e.target.value })} />}</td>
            <td>{isNew(l) ? <UnitInput value={l.new_unit ?? ''} onCommit={u => set(l.key, { new_unit: u })} /> : !it ? <UnitCell itemId={null} /> : pack ? <span className="small muted">1 {it.purchase_unit} = {fmtQty(it.purchase_factor)} {it.unit}</span> : it.purchase_unit ? (
              <select className="select sm" value={l.unit_mode} onChange={e => set(l.key, { unit_mode: e.target.value as Line['unit_mode'] })}>
                <option value="purchase">{it.purchase_unit}</option><option value="base">{it.unit}</option>
              </select>
            ) : canUnit ? (
              <UnitInput value={it.unit} onCommit={u => void run('update_item_basic', { id: it.id, unit: u }, `Đã đổi đơn vị “${it.name}”: ${it.unit} → ${u}`)} />
            ) : <UnitCell itemId={it.id} unit={it.unit} />}</td>
            <td><MoneyInput value={l.price} onChange={v => set(l.key, { price: v })} unit={(it || isNew(l)) ? priceUnit(l, it) : undefined} /><LastPriceHint l={l} it={it} prices={prices} /></td>
            <td><input className="input sm" type="date" style={{ width: '100%', borderColor: need && !l.expiry_date && l.qty ? 'var(--td-danger)' : undefined }} value={l.expiry_date} min={date} onChange={e => set(l.key, { expiry_date: e.target.value })} /></td>
            <td className="num">{l.price && l.qty ? <b>{fmtMoney(lineAmount(l, it))}</b> : <span className="muted">—</span>}</td>
            <td><button className="btn btn-ghost btn-sm icon-only" onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [newLine()])} aria-label="Xóa dòng"><Trash2 size={15} /></button></td>
          </tr>
        );
      })}</tbody>
      {lines.some(l => l.price && l.qty) && <tfoot><tr><td colSpan={5} className="num"><b>Tổng tiền phiếu</b></td>
        <td className="num"><b>{fmtMoney(lines.reduce((a, l) => a + lineAmount(l, l.item_id ? byId.get(l.item_id) : undefined), 0))}</b></td><td /></tr></tfoot>}
    </table></div>

  </>);
}

function useLineCheck(lines: Line[]) {
  const items = useRpc<Item[]>('list_items');
  const byId = useMemo(() => new Map((items.data ?? []).map(i => [i.id, i])), [items.data]);
  const valid = lines.filter(l => (l.item_id || (isNew(l) && l.new_name!.trim() && l.new_unit?.trim())) && Number(l.qty) > 0);
  const missingLot = valid.some(l => l.item_id && byId.get(l.item_id)?.track_lot && (!l.lot_no.trim() || !l.expiry_date));
  const missingGroup = valid.some(l => isNew(l) && !l.new_group);
  const payload = valid.map(l => {
    const price = l.price ? Number(l.price) : null;
    if (!l.item_id) return { item_id: null, new_item: { name: l.new_name!.trim(), unit: l.new_unit!.trim(), group_id: l.new_group || null },
      qty: Number(l.qty), unit_mode: 'base', lot_no: l.lot_no.trim(), expiry_date: l.expiry_date || null, unit_price: price };
    const it = byId.get(l.item_id!);
    let qty = Number(l.qty), unit_mode = l.unit_mode;
    if (hasPack(it)) { // tròn hộp thì ghi phiếu theo hộp, có lẻ thì ghi theo đơn vị nhỏ
      const b = baseQty(l, it), f = Number(it.purchase_factor);
      [qty, unit_mode] = b % f === 0 ? [b / f, 'purchase'] : [b, 'base'];
    }
    // Đơn giá gửi lên theo đúng đơn vị ghi trên phiếu (vật tư quy đổi ghi theo đơn vị nhỏ thì chia ra)
    const unit_price = price == null ? null : hasPack(it) && unit_mode === 'base' ? price / Number(it!.purchase_factor) : price;
    return { item_id: l.item_id, qty, unit_mode, lot_no: l.lot_no.trim(), expiry_date: l.expiry_date || null, unit_price };
  });
  const total = valid.reduce((a, l) => a + lineAmount(l, l.item_id ? byId.get(l.item_id) : undefined), 0);
  return { valid, missingLot, missingGroup, payload, total };
}

function ReceiptForm() {
  const { branchId, today, has, session, toast, groups } = useApp();
  const empty: FormDraft = { date: today, supplier: '', source: 'Nhập tay chi nhánh', note: '', lines: [newLine()] };
  const draftKey = `kho-draft-receipt-${session.profile?.id}-${branchId}`;
  // Mở lại phiếu lưu tạm (nếu có) ngay khi vào trang
  const [initial] = useState(() => readDraft<FormDraft>(draftKey));
  const restored = Boolean(initial);
  const [form, setForm] = useState<FormDraft>(() => {
    if (!initial) return empty;
    seq = Math.max(seq, ...initial.lines.map(l => l.key + 1));
    return initial;
  });
  const draft = useFormDraft<FormDraft>(draftKey, form, f => !f.supplier.trim() && !f.note.trim() && f.lines.every(l => !l.item_id && !l.qty && !isNew(l)));
  const up = (p: Partial<FormDraft>) => setForm(f => ({ ...f, ...p }));
  const setLines = (fn: (ls: Line[]) => Line[]) => setForm(f => ({ ...f, lines: fn(f.lines) }));
  const { run, busy } = useAction();
  const { valid, missingLot, missingGroup, payload, total } = useLineCheck(form.lines);
  const isMobile = useIsMobile();
  const prices = usePrices();
  const [wiz, setWiz] = useState(0);
  const items = useRpc<Item[]>('list_items');
  const active = useMemo(() => (items.data ?? []).filter(i => i.active), [items.data]);
  const byId = useMemo(() => new Map(active.map(i => [i.id, i])), [active]);
  const setL = (key: number, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));

  async function submit() {
    const r = await run('record_receipt', { branch_id: branchId, receipt_date: form.date, supplier: form.supplier, note: form.note, source: form.source, lines: payload },
      `Đã nhập kho ${valid.length} vật tư${valid.some(isNew) ? ` (đã thêm ${valid.filter(isNew).length} vật tư mới vào Danh mục)` : ''}`);
    if (r) { draft.clear(); setForm({ ...empty, date: form.date }); setWiz(0); }
  }
  const discard = () => { draft.clear(); setForm(empty); };
  const saveDraft = () => { if (draft.save()) toast('Đã lưu tạm phiếu trên máy này. Lần sau mở Nhập kho sẽ tự hiện lại.', 'success'); else toast('Trình duyệt chặn lưu tạm.', 'danger'); };

  // ---------- Điện thoại: nút mở popup 3 bước ----------
  if (isMobile) return (
    <section className="panel">
      <button className="btn btn-primary" style={{ width: '100%', height: 44, justifyContent: 'center', fontSize: 15 }} onClick={() => setWiz(1)}>
        <Plus size={18} /> {valid.length ? `Tiếp tục phiếu đang nhập (${valid.length} vật tư)` : 'Nhập kho'}</button>
      {draft.saved && valid.length > 0 && <div className="row small muted" style={{ marginTop: 8, justifyContent: 'center' }}><Clock size={13} /> Lưu tạm lúc {fmtDateTime(draft.saved.at)}
        <button className="btn btn-ghost btn-sm" onClick={discard}><X size={13} /> Bỏ</button></div>}
      {wiz > 0 && <Modal onClose={() => setWiz(0)}
        title={<span className="guide-title"><small>NHẬP KHO · BƯỚC {wiz}/3</small>{['', 'Vật tư & số lượng', 'Đơn giá & hạn dùng', 'Thông tin phiếu'][wiz]}</span>}
        footer={<>
          {wiz > 1 ? <button className="btn" onClick={() => setWiz(wiz - 1)}><ChevronLeft size={16} /> Quay lại</button> : <button className="btn" onClick={() => setWiz(0)}>Đóng</button>}
          <span className="spacer" />
          {wiz < 3 ? <button className="btn btn-primary" disabled={!valid.length || missingGroup || (wiz === 2 && missingLot)} onClick={() => setWiz(wiz + 1)}>Tiếp{wiz === 1 ? ` (${valid.length} vật tư)` : ''} <ChevronRight size={16} /></button>
            : <><button className="btn" onClick={saveDraft}><Clock size={16} /> Lưu tạm</button>
              <button className="btn btn-primary" title={missingGroup ? 'Vật tư mới chưa chọn nhóm' : undefined} disabled={busy || !valid.length || missingLot || missingGroup} onClick={submit}><Save size={16} /> Lưu phiếu</button></>}
        </>}>
        <div className="wiz-steps">{[1, 2, 3].map(i => <span key={i} className={i <= wiz ? 'on' : ''} />)}</div>
        {wiz === 1 && <>
          {form.lines.map((l, idx) => {
            const it = l.item_id ? byId.get(l.item_id) : undefined;
            const pack = hasPack(it);
            return (
              <div key={l.key} className="wiz-card">
                <div className="wiz-card-head wiz-line">
                  <div>{isNew(l) ? <input className="input sm" value={l.new_name} onChange={e => setL(l.key, { new_name: e.target.value })} placeholder="Tên vật tư mới" />
                    : <ItemPicker items={active} value={l.item_id} placeholder={`Tìm vật tư ${idx + 1}…`} onCreate={name => setL(l.key, startNew(name))}
                    onChange={id => setL(l.key, { ...clearNew, item_id: id, price: lastPrice(byId.get(id), prices), unit_mode: byId.get(id)?.purchase_unit ? 'purchase' : 'base' })}
                    exclude={form.lines.filter(x => x.key !== l.key).map(x => x.item_id!).filter(Boolean)} />}</div>
                  {isNew(l) ? <span className="wiz-qty"><input className="input sm num" type="number" min={0} step="any" placeholder="SL" value={l.qty}
                        onChange={e => setL(l.key, { qty: e.target.value })} /><span className="qp-u">{l.new_unit}</span></span> : it ? <span className="wiz-qty">{pack ? <QtyInput value={l.qty === '' ? '' : String(baseQty(l, it))} onChange={v => setL(l.key, { qty: v, unit_mode: 'base' })} unit={it} placeholder="0" />
                    : <><input className="input sm num" type="number" min={0} step="any" placeholder="SL" value={l.qty}
                        onChange={e => setL(l.key, { qty: e.target.value, unit_mode: 'base' })} /><span className="qp-u">{it.unit}</span></>}</span> : <span className="wiz-qty"><input className="input sm num" disabled placeholder="SL" aria-label="Số lượng" /><span className="qp-u" /></span>}
                  <button className="btn btn-ghost btn-sm icon-only" aria-label="Xóa dòng" onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [newLine()])}><Trash2 size={15} /></button>
                </div>
                {it?.track_lot && <span className="small text-warning">Cần nhập số lô / hạn dùng ở bước sau</span>}
                {isNew(l) && <div className="row" style={{ gap: 6, flexWrap: 'nowrap', marginTop: 6 }}><Badge tone="info">Mới</Badge>
                  <UnitInput value={l.new_unit ?? ''} onCommit={u => setL(l.key, { new_unit: u })} />
                  <select className="select sm" style={{ flex: 1, minWidth: 0, borderColor: l.new_group ? undefined : 'var(--td-danger)' }} aria-label="Nhóm (bắt buộc)" value={l.new_group ?? ''} onChange={e => setL(l.key, { new_group: e.target.value ? Number(e.target.value) : '' })}>
                    <option value="">Chọn nhóm…</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
                  <button className="btn btn-ghost btn-sm icon-only" aria-label="Bỏ vật tư mới" onClick={() => setL(l.key, clearNew)}><X size={14} /></button></div>}
              </div>
            );
          })}
          <button className="btn btn-sm" onClick={() => setLines(ls => [...ls, newLine()])}><Plus size={14} /> Thêm vật tư</button>
        </>}
        {wiz === 2 && valid.map(l => {
          const it = l.item_id ? byId.get(l.item_id) : undefined;
          const need = it?.track_lot;
          return (
            <div key={l.key} className="wiz-card">
              <div><b>{it?.name ?? l.new_name}</b> <span className="small muted">· {it ? fmtUnits(baseQty(l, it), it) : `${l.qty} ${l.new_unit}`}</span>{need && <span className="small text-warning"> · bắt buộc</span>}</div>
              <div className="form-grid">
                <Field label={`Đơn giá (đ/${priceUnit(l, it)})`}><MoneyInput value={l.price} onChange={v => setL(l.key, { price: v })} style={{ width: '100%' }} /><LastPriceHint l={l} it={it} prices={prices} /></Field>
                {(need || l.lot_no) && <Field label={need ? 'Số lô *' : 'Số lô'}><input className="input" value={l.lot_no} onChange={e => setL(l.key, { lot_no: e.target.value })}
                  style={need && !l.lot_no.trim() ? { borderColor: 'var(--td-danger)' } : undefined} /></Field>}
                <Field label={need ? 'Hạn sử dụng *' : 'Hạn sử dụng'}><input className="input" type="date" value={l.expiry_date} min={form.date} onChange={e => setL(l.key, { expiry_date: e.target.value })}
                  style={need && !l.expiry_date ? { borderColor: 'var(--td-danger)' } : undefined} /></Field>
              </div>
            </div>
          );
        })}
        {wiz === 3 && <>
          <div className="wiz-sum"><b>{valid.length} vật tư{total > 0 ? ` · ${fmtMoney(total)}` : ''}</b>
            <ul>{valid.map(l => { const it = l.item_id ? byId.get(l.item_id) : undefined; return <li key={l.key}>{it?.name ?? <>{l.new_name} <Badge tone="info">Mới</Badge></>}: <b>{it ? fmtUnits(baseQty(l, it), it) : `${l.qty} ${l.new_unit}`}</b>{l.price ? ` · ${fmtMoney(lineAmount(l, it))}` : ''}{l.lot_no ? ` · lô ${l.lot_no}` : ''}</li>; })}</ul></div>
          <div className="form-grid">
            <Field label="Ngày nhập"><input className="input" type="date" value={form.date} max={today} onChange={e => up({ date: e.target.value })} /></Field>
            <Field label="Nhà cung cấp / nguồn hàng"><input className="input" value={form.supplier} onChange={e => up({ supplier: e.target.value })} placeholder="VD: Công ty ABC" /></Field>
            {has('inv_all_branches') && <Field label="Loại nhập"><select className="select" value={form.source} onChange={e => up({ source: e.target.value })}>
              <option>Nhập tay chi nhánh</option><option>Kế toán phân bổ</option><option>Tồn đầu kỳ</option></select></Field>}
            <Field label="Ghi chú"><input className="input" value={form.note} onChange={e => up({ note: e.target.value })} placeholder="Số hóa đơn, người giao…" /></Field>
          </div>
        </>}
      </Modal>}
    </section>
  );

  return (
    <section className="panel">
      <div className="panel-head"><h2>Phiếu nhập mới</h2>
        {draft.saved && <span className="small muted"><Clock size={13} style={{ verticalAlign: -2 }} /> {restored ? 'Đang mở phiếu lưu tạm' : 'Đã lưu tạm'} lúc {fmtDateTime(draft.saved.at)}
          {' '}<button className="btn btn-ghost btn-sm" onClick={discard}><X size={13} /> Bỏ phiếu tạm</button></span>}
      </div>
      <div className="form-grid" style={{ marginBottom: 10 }}>
        <Field label="Ngày nhập"><input className="input" type="date" value={form.date} max={today} onChange={e => up({ date: e.target.value })} /></Field>
        <Field label="Nhà cung cấp / nguồn hàng"><input className="input" value={form.supplier} onChange={e => up({ supplier: e.target.value })} placeholder="VD: Công ty ABC" /></Field>
        {has('inv_all_branches') && <Field label="Loại nhập"><select className="select" value={form.source} onChange={e => up({ source: e.target.value })}>
          <option>Nhập tay chi nhánh</option><option>Kế toán phân bổ</option><option>Tồn đầu kỳ</option></select></Field>}
        <Field label="Ghi chú"><input className="input" value={form.note} onChange={e => up({ note: e.target.value })} placeholder="Số hóa đơn, người giao…" /></Field>
      </div>
      <LinesEditor lines={form.lines} setLines={setLines} date={form.date} allowNew />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={() => setLines(ls => [...ls, newLine()])}><Plus size={16} /> Thêm dòng</button>
        <span className="spacer" />
        {missingLot && <span className="small" style={{ color: 'var(--td-danger)' }}>Còn vật tư thiếu số lô / hạn dùng</span>}
        <button className="btn" onClick={saveDraft}><Clock size={16} /> Lưu tạm</button>
        <button className="btn btn-primary" title={missingGroup ? 'Vật tư mới chưa chọn nhóm' : undefined} disabled={busy || !valid.length || missingLot || missingGroup} onClick={submit}><Save size={16} /> Lưu phiếu nhập</button>
      </div>
    </section>
  );
}

function ReceiptHistory({ docs, from, to, setFrom, setTo }: {
  docs: { data: ReceiptDoc[] | null; loading: boolean; error: string | null }; from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void;
}) {
  const { branchId, has } = useApp();
  const pg = usePaged(docs.data ?? [], [branchId, from, to]);
  // Mỗi phiếu 1 dòng; bấm vào mới tải chi tiết (đỡ tốn dữ liệu)
  const [openId, setOpenId] = useState<number | null>(null);
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const canEdit = has('inv_receipt_edit');
  const isMobile = useIsMobile();
  const open = (id: number, m: 'view' | 'edit' | 'delete') => { setOpenId(id); setMode(m); };
  const items = (d: ReceiptDoc) => <>{d.preview}{Number(d.line_count) > 3 && <span className="muted"> … và {Number(d.line_count) - 3} vật tư khác</span>}</>;
  const actions = (d: ReceiptDoc) => canEdit && <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }} onClick={e => e.stopPropagation()}>
    <button className="btn btn-sm" onClick={() => open(d.id, 'edit')}><Pencil size={13} /> Sửa</button>
    <button className="btn btn-sm btn-danger" onClick={() => open(d.id, 'delete')} aria-label="Xóa phiếu"><Trash2 size={13} /> Xóa</button></span>;
  return (
    <section className="panel">
      <div className="panel-head"><h2>Lịch sử nhập kho</h2>
        <div className="row date-range"><input className="input sm" type="date" value={from} onChange={e => setFrom(e.target.value)} /> → <input className="input sm" type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
      </div>
      {docs.loading ? <Loading /> : docs.error ? <div className="notice danger">{docs.error}</div> : !docs.data?.length ? <Empty>Chưa có phiếu nhập.</Empty> : isMobile ? (
        <><ListSm rows={pg.shown.map(d => ({ key: d.id, onClick: () => open(d.id, 'view'), title: <>{fmtDate(d.receipt_date)}{d.supplier ? ` · ${d.supplier}` : ''}</>,
          sub: <span className="one-line">{d.preview}</span>, right: d.total_amount ? fmtMoney(d.total_amount) : `${d.line_count} vật tư`, rightSub: d.total_amount ? `${d.line_count} vật tư` : undefined }))} />{pg.pager}</>
      ) : (
        <><div className="table-wrap"><table className="data">
          <thead><tr><th style={{ width: 110 }}>Ngày</th><th style={{ width: 170 }}>Nguồn</th><th>Vật tư</th><th className="num" style={{ width: 90 }}>Số vật tư</th><th className="num" style={{ width: 130 }}>Tổng tiền</th><th style={{ width: 190 }}>Người nhập</th><th style={{ width: 150 }} /></tr></thead>
          <tbody>{pg.shown.map(d => (
            <tr key={d.id} className="clickable" onClick={() => open(d.id, 'view')} title="Bấm để xem chi tiết phiếu">
              <td className="nowrap">{fmtDate(d.receipt_date)}<div className="item-code">#{d.id}</div></td>
              <td className="small">{d.source}{d.supplier ? <div className="item-code">{d.supplier}</div> : null}</td>
              <td className="small">{items(d)}</td>
              <td className="num">{d.line_count}</td>
              <td className="num">{d.total_amount ? <b>{fmtMoney(d.total_amount)}</b> : <span className="muted">—</span>}</td>
              <td className="small">{d.created_by_name}<div className="item-code">{fmtDateTime(d.created_at)}</div>
                {d.updated_at && <div className="item-code" style={{ color: 'var(--td-warning, #b45309)' }}>Sửa: {d.updated_by_name} · {fmtDateTime(d.updated_at)}</div>}</td>
              <td>{actions(d)}</td>
            </tr>))}</tbody>
        </table></div>{pg.pager}</>
      )}
      {openId !== null && <ReceiptOpen id={openId} mode={mode} setMode={setMode} canEdit={canEdit} onClose={() => setOpenId(null)} />}
    </section>
  );
}

/** Tải chi tiết 1 phiếu rồi mở: xem / sửa / xóa */
function ReceiptOpen({ id, mode, setMode, canEdit, onClose }: { id: number; mode: 'view' | 'edit' | 'delete'; setMode: (m: 'view' | 'edit' | 'delete') => void; canEdit: boolean; onClose: () => void }) {
  const r = useRpc<ReceiptDoc[]>('list_receipts', { id });
  const { run, busy } = useAction();
  const U = useUnits();
  // Chỉ nhận đúng phiếu đã bấm (máy chủ chưa cập nhật SQL sẽ trả cả danh sách → không được lấy nhầm phiếu đầu tiên)
  const doc = r.data?.find(d => d.id === id);
  if (!doc) return <Modal title={`Phiếu nhập #${id}`} onClose={onClose}>{r.error ? <div className="notice danger">{r.error}</div>
    : r.loading ? <Loading /> : <div className="notice warning">Chưa xem được chi tiết phiếu #{id}. Máy chủ cần chạy bản cập nhật SQL mới nhất (setup.sql).</div>}</Modal>;
  const lines = doc.lines ?? [];
  const hasLot = lines.some(l => l.lot_no);
  const total = lines.reduce((a, l) => a + Number(l.amount ?? 0), 0);
  const doPrint = () => {
    const rows = lines.map((ln, i) => `<tr><td class="num">${i + 1}</td><td>${esc(ln.item_code)}</td><td>${esc(ln.item_name)}</td>
      <td class="num">${esc(U(ln.qty, ln.item_id, ln.unit))}</td>
      <td class="num">${ln.unit_price != null ? esc(fmtMoney(ln.unit_price)) + '/' + esc(ln.input_unit) : ''}</td>
      <td class="num">${ln.amount != null ? esc(fmtMoney(ln.amount)) : ''}</td>
      ${hasLot ? `<td>${esc(ln.lot_no)}</td>` : ''}<td>${ln.expiry_date ? esc(fmtDate(ln.expiry_date)) : ''}</td></tr>`).join('');
    printPage({
      title: 'Phiếu nhập kho', subtitle: `Số #${doc.id} · ngày ${fmtDate(doc.receipt_date)}`, branch: doc.branch_name,
      meta: [['Chi nhánh / kho', doc.branch_name], ['Loại nhập', doc.source], ['Nhà cung cấp', doc.supplier], ['Người nhập', `${doc.created_by_name ?? ''} · ${fmtDateTime(doc.created_at)}`],
        ...(doc.note ? [['Ghi chú', doc.note] as [string, string]] : [])],
      body: `<table><thead><tr><th class="num">STT</th><th>Mã</th><th>Vật tư</th><th class="num">Số lượng</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th>${hasLot ? '<th>Lô</th>' : ''}<th>Hạn dùng</th></tr></thead>
        <tbody>${rows}</tbody>${total > 0 ? `<tfoot><tr><td colspan="5" class="num">Tổng tiền phiếu</td><td class="num">${esc(fmtMoney(total))}</td><td colspan="${hasLot ? 2 : 1}"></td></tr></tfoot>` : ''}</table>`,
      signatures: ['Người lập phiếu', 'Người giao hàng', 'Thủ kho'],
    });
  };
  if (mode === 'edit') return <EditReceiptModal doc={doc} onClose={onClose} />;
  if (mode === 'delete') return (
    <ReasonModal title={`Xóa phiếu nhập #${doc.id}`} label="Lý do xóa (không bắt buộc)" required={false} confirmText="Xóa phiếu & trừ tồn" tone="danger" busy={busy}
      onClose={onClose}
      onConfirm={async reason => { if (await run('delete_receipt', { id: doc.id, reason }, `Đã xóa phiếu nhập #${doc.id}, tồn kho đã trừ lại`)) onClose(); }}>
      <p className="small" style={{ marginTop: 0 }}>Phiếu ngày {fmtDate(doc.receipt_date)} · {lines.length} vật tư: {lines.slice(0, 4).map(l => l.item_name).join(', ')}{lines.length > 4 ? '…' : ''}.</p>
      <p className="small muted">Số đã nhập sẽ được trừ khỏi tồn kho đúng lô. Nếu hàng của phiếu đã xuất dùng / chuyển đi thì không xóa được — khi đó hãy sửa phiếu.</p>
    </ReasonModal>);
  return (
    <Modal size="wide" title={`Phiếu nhập #${doc.id} · ${fmtDate(doc.receipt_date)}`} onClose={onClose} footer={<>
      {canEdit && <button className="btn btn-danger" onClick={() => setMode('delete')}><Trash2 size={15} /> Xóa phiếu</button>}
      <span className="spacer" />
      <button className="btn" onClick={doPrint}><Printer size={15} /> In phiếu</button>
      <button className="btn" onClick={onClose}>Đóng</button>
      {canEdit && <button className="btn btn-primary" onClick={() => setMode('edit')}><Pencil size={15} /> Sửa phiếu</button>}
    </>}>
      <div className="detail-grid">
        <div><small>Chi nhánh</small><b>{doc.branch_name}</b></div>
        <div><small>Nguồn</small><b>{doc.source}</b></div>
        <div><small>Nhà cung cấp</small><b>{doc.supplier || '—'}</b></div>
        <div><small>Người nhập</small><b>{doc.created_by_name}</b> <span className="small muted">{fmtDateTime(doc.created_at)}</span></div>
      </div>
      {doc.note && <p className="small" style={{ marginTop: 0 }}>Ghi chú: {doc.note}</p>}
      {doc.updated_at && <p className="small" style={{ marginTop: 0, color: 'var(--td-warning)' }}>Đã sửa bởi {doc.updated_by_name} lúc {fmtDateTime(doc.updated_at)}</p>}
      <ListSm rows={[...lines.map(ln => ({ key: ln.id, title: ln.item_name, sub: [ln.unit_price != null && `${fmtMoney(ln.unit_price)}/${ln.input_unit}`, ln.lot_no && `lô ${ln.lot_no}`, ln.expiry_date && `HSD ${fmtDate(ln.expiry_date)}`].filter(Boolean).join(' · ') || undefined,
        right: U(ln.qty, ln.item_id, ln.unit), rightSub: ln.amount != null ? fmtMoney(ln.amount) : undefined })), ...(total > 0 ? [{ key: 'total', on: true, title: <b>Tổng tiền phiếu</b>, right: fmtMoney(total) }] : [])]}><div className="table-wrap cards-sm"><table className="data">
        <thead><tr><th>Vật tư</th><th className="num">SL nhập</th><th className="num">Đơn giá</th><th className="num">Thành tiền</th>{hasLot && <th>Lô</th>}<th>Hạn dùng</th></tr></thead>
        <tbody>{lines.map(ln => (
          <tr key={ln.id}>
            <td><span className="item-name">{ln.item_name}</span> <span className="item-code">{ln.item_code}</span></td>
            <td className="num" title={`Ghi trên phiếu: ${fmtQty(ln.input_qty)} ${ln.input_unit}`}>{U(ln.qty, ln.item_id, ln.unit)}</td>
            <td className="num">{ln.unit_price != null ? <>{fmtMoney(ln.unit_price)}<span className="muted small">/{ln.input_unit}</span></> : '—'}</td>
            <td className="num">{ln.amount != null ? fmtMoney(ln.amount) : '—'}</td>
            {hasLot && <td className="mono small">{ln.lot_no || '—'}</td>}<td className="small">{fmtDate(ln.expiry_date)}</td>
          </tr>))}</tbody>
        {total > 0 && <tfoot><tr><td colSpan={3} className="num"><b>Tổng tiền phiếu</b></td><td className="num"><b>{fmtMoney(total)}</b></td><td colSpan={hasLot ? 2 : 1} /></tr></tfoot>}
      </table></div></ListSm>
    </Modal>
  );
}

/** BGĐ / Kế toán sửa phiếu nhập đã lưu: tồn kho điều chỉnh theo chênh lệch */
function EditReceiptModal({ doc, onClose }: { doc: ReceiptDoc; onClose: () => void }) {
  const { today, has } = useApp();
  const items = useRpc<Item[]>('list_items');
  const byId = useMemo(() => new Map((items.data ?? []).map(i => [i.id, i])), [items.data]);
  const [head, setHead] = useState<Head>({ date: doc.receipt_date, supplier: doc.supplier ?? '', source: doc.source, note: doc.note ?? '' });
  const [lines, setLinesState] = useState<Line[] | null>(null);
  // Dựng dòng khi đã có danh mục (cần biết đơn vị nhập của vật tư)
  const ready = lines ?? (items.data ? (doc.lines ?? []).map(ln => {
    const it = byId.get(ln.item_id);
    const purchase = Boolean(it?.purchase_unit && ln.input_unit === it.purchase_unit);
    // Đơn giá lưu theo đơn vị ghi trên phiếu → đổi về đơn vị tính giá của form (vật tư quy đổi: theo hộp)
    const p = ln.unit_price == null ? '' : String(Math.round(Number(ln.unit_price) * (hasPack(it) && !purchase ? Number(it!.purchase_factor) : 1)));
    return { key: seq++, item_id: ln.item_id, qty: String(purchase ? ln.input_qty : ln.qty), unit_mode: purchase ? 'purchase' : 'base', lot_no: ln.lot_no, expiry_date: ln.expiry_date ?? '', price: p } as Line;
  }) : null);
  const setLines = (fn: (ls: Line[]) => Line[]) => setLinesState(fn(ready ?? []));
  const { run, busy } = useAction();
  const { valid, missingLot, missingGroup, payload } = useLineCheck(ready ?? []);
  async function save() {
    const r = await run('edit_receipt', { id: doc.id, receipt_date: head.date, supplier: head.supplier, note: head.note, source: head.source, lines: payload },
      `Đã sửa phiếu nhập #${doc.id}, tồn kho đã điều chỉnh theo chênh lệch`);
    if (r) onClose();
  }
  return (
    <Modal size="xwide" title={`Sửa phiếu nhập #${doc.id} · ${doc.branch_name}`} onClose={onClose} footer={<>
      <div className="foot-summary small muted">Tồn kho chỉ thay đổi theo phần chênh lệch. Không giảm được số hàng đã xuất dùng / chuyển đi.</div>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" title={missingGroup ? 'Vật tư mới chưa chọn nhóm' : undefined} disabled={busy || !valid.length || missingLot || missingGroup} onClick={save}><Save size={16} /> Lưu thay đổi</button>
    </>}>
      <div className="form-grid" style={{ marginBottom: 10 }}>
        <Field label="Ngày nhập"><input className="input" type="date" value={head.date} max={today} onChange={e => setHead(h => ({ ...h, date: e.target.value }))} /></Field>
        <Field label="Nhà cung cấp / nguồn hàng"><input className="input" value={head.supplier} onChange={e => setHead(h => ({ ...h, supplier: e.target.value }))} /></Field>
        {has('inv_all_branches') && <Field label="Loại nhập"><select className="select" value={head.source} onChange={e => setHead(h => ({ ...h, source: e.target.value }))}>
          <option>Nhập tay chi nhánh</option><option>Kế toán phân bổ</option><option>Tồn đầu kỳ</option></select></Field>}
        <Field label="Ghi chú"><input className="input" value={head.note} onChange={e => setHead(h => ({ ...h, note: e.target.value }))} /></Field>
      </div>
      {!ready ? <Loading /> : <>
        <LinesEditor lines={ready} setLines={setLines} date={head.date} />
        <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setLines(ls => [...ls, newLine()])}><Plus size={14} /> Thêm dòng</button>
      </>}
    </Modal>
  );
}
