import { useEffect, useMemo, useState } from 'react';
import { Plus, Banknote, Download, FolderPen, FolderPlus, Merge, Save, Trash2 } from 'lucide-react';
import { useApp } from '../lib/app-context';
import { Badge, Chips, Empty, Field, FilterBlock, FilterPanel, GroupList, ItemPicker, Loading, Modal, MoneyInput, PageHeader, useAction, useIsMobile, usePrices, useRpc, usePaged } from '../components/ui';
import { ListSm } from '../components/mobile-list';
import { fmtDate, fmtMoney, fmtQty, fmtUnits, hasPack, norm } from '../lib/format';
import type { Item, ItemPrice, PriceHistoryRow } from '../lib/types';
import { exportExcel, sheet } from '../lib/excel';

/** Giá theo đơn vị mua: vật tư có quy đổi thì tính theo hộp */
const priceOf = (i: Item, p?: ItemPrice) => p ? Math.round(Number(p.base_price) * (hasPack(i) ? Number(i.purchase_factor) : 1)) : null;
const priceUnitOf = (i: Item) => (hasPack(i) ? i.purchase_unit! : i.unit);

export default function CatalogPage() {
  const { groups, has, branches } = useApp();
  const list = useRpc<Item[]>('list_items');
  const canPrice = has('inv_price_view');
  const prices = usePrices();
  const isMobile = useIsMobile();
  // Nhập giá vốn hàng loạt: cột giá thành ô nhập; giữ số đang gõ khi lọc / sang trang
  const canPriceEdit = canPrice && has('inv_catalog_manage');
  const [priceMode, setPriceMode] = useState(false);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const { run: runPrice, busy: priceBusy } = useAction();
  const curPrice = (i: Item) => String(priceOf(i, prices?.[i.id]) ?? '');
  const priceChanges = (list.data ?? []).filter(i => Number(draft[i.id]) > 0 && draft[i.id] !== curPrice(i));
  const closePrice = () => { setPriceMode(false); setDraft({}); };
  const cancelPrice = () => { if (!priceChanges.length || window.confirm(`Bỏ ${priceChanges.length} giá vừa nhập, chưa lưu?`)) closePrice(); };
  const savePrices = async () => {
    if (await runPrice('save_item_prices', { lines: priceChanges.map(i => ({ item_id: i.id, unit_price: Number(draft[i.id]) })) }, `Đã lưu giá vốn ${priceChanges.length} vật tư`)) closePrice();
  };
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<number | ''>('');
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const canEdit = has('inv_catalog_manage');
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [addGroup, setAddGroup] = useState(false);
  const [lotSel, setLotSel] = useState<'all' | 'yes' | 'no'>('all');
  const [actSel, setActSel] = useState<'all' | 'on' | 'off'>('all');
  const [minSel, setMinSel] = useState<'all' | 'set' | 'none'>('all');
  const [priceSel, setPriceSel] = useState<'all' | 'yes' | 'no'>('all');
  const hasMin = (i: Item) => Number(i.default_min_qty) > 0 || Object.values(i.mins).some(v => Number(v) > 0);
  const rows = useMemo(() => {
    const n = norm(q.trim());
    return (list.data ?? []).filter(i => (group === '' || (i.group_id ?? 0) === group) && (!n || norm(i.name).includes(n) || norm(i.code).includes(n))
      && (lotSel === 'all' || i.track_lot === (lotSel === 'yes'))
      && (actSel === 'all' || i.active === (actSel === 'on'))
      && (priceSel === 'all' || Boolean(prices?.[i.id]) === (priceSel === 'yes'))
      && (minSel === 'all' || hasMin(i) === (minSel === 'set')));
  }, [list.data, q, group, lotSel, actSel, minSel, priceSel, prices]);
  const pg = usePaged(rows, [q, group, lotSel, actSel, minSel, priceSel]);
  const groupCounts = useMemo(() => {
    const m = new Map<number | null, number>();
    for (const i of list.data ?? []) m.set(i.group_id, (m.get(i.group_id) ?? 0) + 1);
    return m;
  }, [list.data]);
  const activeFilters = [group !== '', lotSel !== 'all', actSel !== 'all', minSel !== 'all', priceSel !== 'all'].filter(Boolean).length;
  const clear = () => { setGroup(''); setLotSel('all'); setActSel('all'); setMinSel('all'); setPriceSel('all'); };
  const doExport = () => exportExcel('Danh-muc-vat-tu', [sheet('Danh mục', rows, [
    { header: 'Mã', get: i => i.code, width: 12 }, { header: 'Tên vật tư', get: i => i.name, width: 40 }, { header: 'Nhóm', get: i => i.group_name, width: 24 },
    { header: 'ĐV dùng', get: i => i.unit, width: 9 }, { header: 'ĐV nhập', get: i => i.purchase_unit ?? '', width: 9 }, { header: 'Quy đổi', get: i => Number(i.purchase_factor), width: 9 },
    { header: 'Quản lý lô/HSD', get: i => (i.track_lot ? 'Có' : 'Không'), width: 14 }, { header: 'Tối thiểu mặc định', get: i => Number(i.default_min_qty), width: 16 },
    ...(canPrice ? [{ header: 'Giá vốn', get: (i: Item) => priceOf(i, prices?.[i.id]), width: 18 }, { header: 'Giá tính theo', get: (i: Item) => (prices?.[i.id] ? priceUnitOf(i) : ''), width: 12 },
      { header: 'Ngày có giá', get: (i: Item) => (prices?.[i.id] ? fmtDate(prices[i.id].receipt_date) : ''), width: 18 }] : []),
    ...branches.map(b => ({ header: 'Tối thiểu ' + b.name, get: (i: Item) => Number(i.mins[String(b.id)] ?? i.default_min_qty), width: 14 })),
    { header: 'Đang dùng', get: i => (i.active ? 'Có' : 'Ngưng'), width: 10 },
  ])]);
  return (
    <>
      <PageHeader title="Danh mục vật tư" description="Tên – đơn vị tính – nhóm – quản lý số lô/hạn dùng – tồn tối thiểu (mặc định và riêng từng chi nhánh)."
        actions={<>{has('inv_report_export') && <button className="btn" onClick={doExport}><Download size={16} /> {isMobile ? 'Excel' : 'Xuất Excel'}</button>}
          {has('inv_group_manage') && <button className="btn" onClick={() => setAddGroup(true)}><FolderPlus size={16} /> {isMobile ? 'Nhóm' : 'Thêm nhóm'}</button>}
          {has('inv_group_manage') && <button className="btn" onClick={() => setGroupsOpen(true)}><FolderPen size={16} /> {isMobile ? 'Sửa nhóm' : 'Sửa tên nhóm'}</button>}
          {canPriceEdit && !priceMode && <button className="btn" onClick={() => setPriceMode(true)}><Banknote size={16} /> {isMobile ? 'Giá vốn' : 'Nhập giá vốn'}</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Thêm vật tư</button>}</>} />
      <div className="list-layout">
      <FilterPanel active={activeFilters} onClear={clear}>
        <FilterBlock title="Nhóm hàng"><GroupList groups={groups} counts={groupCounts} value={group} onChange={setGroup} /></FilterBlock>
        <FilterBlock title="Quản lý lô / HSD"><Chips value={lotSel} onChange={setLotSel} options={[['all', 'Tất cả'], ['yes', 'Có'], ['no', 'Không']] as const} /></FilterBlock>
        <FilterBlock title="Tồn tối thiểu"><Chips value={minSel} onChange={setMinSel} options={[['all', 'Tất cả'], ['set', 'Đã đặt'], ['none', 'Chưa đặt']] as const} /></FilterBlock>
        {canPrice && <FilterBlock title="Giá vốn"><Chips value={priceSel} onChange={setPriceSel} options={[['all', 'Tất cả'], ['yes', 'Đã có'], ['no', 'Chưa có']] as const} /></FilterBlock>}
        <FilterBlock title="Trạng thái"><Chips value={actSel} onChange={setActSel} options={[['all', 'Tất cả'], ['on', 'Đang dùng'], ['off', 'Ngưng dùng']] as const} /></FilterBlock>
      </FilterPanel>
      <section className="panel">
        <div className="toolbar">
          <input className="input" placeholder={isMobile ? 'Tìm tên hoặc mã…' : 'Tìm theo mã, tên vật tư (gõ không dấu được)…'} value={q} onChange={e => setQ(e.target.value)} />
          <span className="muted small">{rows.length} vật tư</span>
        </div>
        {priceMode && <div className="toolbar price-bar">
          <span className="small"><b>Đang nhập giá vốn</b><span className="hide-mobile">. Gõ giá vào cột Giá vốn, Enter để xuống dòng dưới. Lọc hoặc sang trang không mất số đã gõ.</span></span>
          <span className="spacer" />
          <button className="btn" onClick={cancelPrice}>Hủy</button>
          <button className="btn btn-primary" disabled={priceBusy || !priceChanges.length} onClick={() => void savePrices()}><Save size={16} /> Lưu giá{priceChanges.length ? ` (${priceChanges.length})` : ''}</button>
        </div>}
        {list.loading ? <Loading /> : list.error ? <div className="notice danger">{list.error}</div> : !rows.length ? <Empty>Chưa có vật tư.</Empty> : (
          <><ListSm head={['Vật tư', canPrice ? 'Giá vốn' : 'Đơn vị']} rows={pg.shown.map(i => {
            const p = prices?.[i.id];
            return { key: i.id, dim: !i.active, title: i.name, sub: priceMode ? undefined : <>{i.group_name}{!i.active && ' · Ngưng dùng'}</>, onClick: () => setEditing(i),
              right: priceMode ? undefined : !canPrice ? i.unit : p ? fmtMoney(priceOf(i, p)!) : <span className="muted small" style={{ fontWeight: 400 }}>Chưa có giá</span>, rightSub: !priceMode && canPrice && p ? `/${priceUnitOf(i)}` : undefined,
              action: priceMode && <div className="price-cell" style={{ width: 170 }} onKeyDown={e => {
                  if (e.key !== 'Enter') return;
                  const all = [...document.querySelectorAll<HTMLInputElement>('.price-cell input')];
                  all[all.indexOf(e.target as HTMLInputElement) + 1]?.focus();
                }}><MoneyInput value={draft[i.id] ?? curPrice(i)} onChange={v => setDraft(d => ({ ...d, [i.id]: v }))} unit={priceUnitOf(i)} /></div> };
          })}><div className="table-wrap cards-sm"><table className="data fixed-cols" style={canPrice && !isMobile ? { minWidth: priceMode ? 760 : 980 } : undefined}>
            <thead><tr><th style={{ width: 84 }}>Mã</th><th>Tên vật tư</th><th style={{ width: 120 }}>Nhóm</th><th style={{ width: 64 }}>ĐV dùng</th><th style={{ width: 96 }}>ĐV nhập</th>{canPrice && <th className="num" style={{ width: priceMode ? 190 : 130 }}>Giá vốn</th>}{!priceMode && <><th style={{ width: 80 }}>Lô / HSD</th><th className="num" style={{ width: 96 }}>Tối thiểu mặc định</th><th style={{ width: 90 }}>Riêng chi nhánh</th></>}</tr></thead>
            <tbody>{pg.shown.map(i => (
              <tr key={i.id} className="clickable" onClick={() => setEditing(i)} style={i.active ? undefined : { opacity: .5 }}>
                <td className="mono small">{i.code}</td><td className="item-name">{i.name}{!i.active && <> <Badge>Ngưng dùng</Badge></>}</td>
                <td className="small">{i.group_name}</td><td>{i.unit}</td>
                <td className="small">{i.purchase_unit ? `${i.purchase_unit} = ${fmtQty(i.purchase_factor)} ${i.unit}` : '—'}</td>
                {canPrice && (priceMode ? <td className="price-cell" style={{ cursor: 'default' }} onClick={e => e.stopPropagation()} onKeyDown={e => {
                  if (e.key !== 'Enter') return;
                  const all = [...document.querySelectorAll<HTMLInputElement>('.price-cell input')];
                  all[all.indexOf(e.target as HTMLInputElement) + 1]?.focus();
                }}><MoneyInput value={draft[i.id] ?? curPrice(i)} onChange={v => setDraft(d => ({ ...d, [i.id]: v }))} unit={priceUnitOf(i)} /></td> : <td className="num">{prices?.[i.id] ? <><b>{fmtMoney(priceOf(i, prices[i.id])!)}</b><div className="item-code">/{priceUnitOf(i)} · {fmtDate(prices[i.id].receipt_date)}</div></> : <span className="muted">—</span>}</td>)}
                {!priceMode && <>
                <td>{i.track_lot ? <Badge tone="primary">Bắt buộc</Badge> : <span className="muted small">Không</span>}</td>
                <td className="num">{fmtUnits(i.default_min_qty, i, { bare: true })}</td>
                <td className="small">{Object.keys(i.mins).length ? `${Object.keys(i.mins).length} chi nhánh` : '—'}</td>
                </>}
              </tr>
            ))}</tbody>
          </table></div></ListSm>{pg.pager}</>
        )}
      </section>
      </div>
      {groupsOpen && <GroupsModal counts={groupCounts} onClose={() => setGroupsOpen(false)} />}
      {addGroup && <AddGroupModal onClose={() => setAddGroup(false)} />}
      {editing && <ItemModal items={list.data ?? []} item={editing === 'new' ? null : editing} price={editing === 'new' ? '' : curPrice(editing)} onClose={() => setEditing(null)} />}
    </>
  );
}

function ItemModal({ items, item, price, onClose }: { items: Item[]; item: Item | null; price: string; onClose: () => void }) {
  const [merging, setMerging] = useState(false);
  const { groups, has, branches, canAct, toast } = useApp();
  const canEdit = has('inv_catalog_manage');
  const canMin = has('inv_min_manage');
  const canPrice = has('inv_price_view');
  const [cost, setCost] = useState(price);
  useEffect(() => setCost(price), [price]);   // xóa giá gõ nhầm trong lịch sử → ô giá về giá còn lại
  const [f, setF] = useState(() => ({
    code: item?.code ?? '', name: item?.name ?? '', group_id: item?.group_id ?? null, unit: item?.unit ?? '',
    purchase_unit: item?.purchase_unit ?? '', purchase_factor: String(item?.purchase_factor ?? 1), track_lot: item?.track_lot ?? false,
    default_min_qty: String(item?.default_min_qty ?? 0), note: item?.note ?? '', active: item?.active ?? true,
  }));
  const [mins, setMins] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(item?.mins ?? {}).map(([k, v]) => [k, String(v)])));
  const { run, busy } = useAction();
  const up = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }));

  async function save() {
    let id = item?.id;
    if (canEdit) {
      const r = await run<{ id: number }>('save_item', { ...f, id: item?.id ?? null });
      if (!r) return;
      id = r.id;
      if (canPrice && Number(cost) > 0 && cost !== price && !(await run('save_item_prices', { lines: [{ item_id: id, unit_price: Number(cost) }] }))) return;
    }
    if (canMin && id) {
      for (const b of branches) {
        if (!canAct(b.id)) continue;
        const before = item?.mins[String(b.id)];
        const now = mins[String(b.id)];
        const changed = (before == null ? '' : String(before)) !== (now ?? '');
        if (changed && !(await run('save_min_qty', { item_id: id, branch_id: b.id, min_qty: now === '' || now == null ? null : Number(now) }))) return;
      }
    }
    toast('Đã lưu vật tư', 'success');
    onClose();
  }
  return (
    <>
    <Modal title={item ? `Vật tư ${item.code}` : 'Thêm vật tư'} onClose={onClose} footer={<>
      {item && canEdit && <button className="btn btn-danger" disabled={busy} title="Xóa vật tư tạo thừa / nhầm (chỉ khi chưa có phiếu nào dùng tới)"
        onClick={async () => { if (window.confirm(`Xóa hẳn “${item.name}” khỏi danh mục?`) && await run('delete_item', { id: item.id }, `Đã xóa “${item.name}” khỏi danh mục`)) onClose(); }}>
        <Trash2 size={15} /> Xóa vật tư</button>}
      {item && canEdit && has('inv_doc_delete') && <button className="btn" disabled={busy} title="Chuyển toàn bộ tồn và lịch sử sang một mã khác rồi xóa mã này" onClick={() => setMerging(true)}><Merge size={15} /> Gộp vào mã khác</button>}
      <span className="spacer" />
      <button className="btn" onClick={onClose}>Đóng</button>
      {(canEdit || canMin) && <button className="btn btn-primary" disabled={busy || (canEdit && ((item && !f.code.trim()) || !f.name.trim() || !f.unit.trim() || f.group_id == null))} onClick={save}>Lưu</button>}
    </>}>
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="form-grid">
          <Field label={item ? 'Mã vật tư' : 'Mã vật tư (để trống = tự tạo)'}><input className="input" value={f.code} onChange={e => up({ code: e.target.value.toUpperCase() })} placeholder={item ? 'VD: TT-LIDO' : 'Tự tạo: VT-0001, VT-0002…'} /></Field>
          <Field label="Nhóm"><select className="select" value={f.group_id ?? ''} onChange={e => up({ group_id: e.target.value ? Number(e.target.value) : null })}>{f.group_id == null && <option value="">— Chọn nhóm (bắt buộc) —</option>}{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
        </div>
        <div style={{ marginTop: 10 }}><Field label="Tên vật tư (gồm hãng, quy cách)"><input className="input" value={f.name} onChange={e => up({ name: e.target.value })} placeholder="VD: Lidocaine 2% 1.8ml" /></Field></div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <Field label="Đơn vị dùng (tính tồn)"><input className="input" value={f.unit} onChange={e => up({ unit: e.target.value })} placeholder="ống, cái, tuýp…" /></Field>
          <Field label="Đơn vị nhập (không bắt buộc)"><input className="input" value={f.purchase_unit} onChange={e => up({ purchase_unit: e.target.value })} placeholder="hộp, vỉ…" /></Field>
          <Field label={`1 ${f.purchase_unit || 'đơn vị nhập'} = ? ${f.unit || 'đơn vị dùng'}`}><input className="input" type="number" min={1} value={f.purchase_factor} onChange={e => up({ purchase_factor: e.target.value })} /></Field>
          <Field label={`Tồn tối thiểu mặc định (${f.unit || 'đv dùng'})`}><input className="input" type="number" min={0} value={f.default_min_qty} onChange={e => up({ default_min_qty: e.target.value })} /></Field>
          {canPrice && <Field label={`Giá vốn (đ/${f.purchase_unit && Number(f.purchase_factor) > 1 ? f.purchase_unit : f.unit || 'đơn vị dùng'})`}><MoneyInput value={cost} onChange={setCost} style={{ width: '100%' }} /></Field>}
        </div>
        <div className="row" style={{ marginTop: 12, gap: 18 }}>
          <label className="check"><input type="checkbox" checked={f.track_lot} onChange={e => up({ track_lot: e.target.checked })} /> Bắt buộc nhập số lô và hạn sử dụng</label>
          <label className="check"><input type="checkbox" checked={f.active} onChange={e => up({ active: e.target.checked })} /> Đang sử dụng</label>
        </div>
        <div style={{ marginTop: 10 }}><Field label="Ghi chú"><input className="input" value={f.note} onChange={e => up({ note: e.target.value })} /></Field></div>
      </fieldset>
      {item && has('inv_price_view') && <PriceHistory item={item} />}
      {item && (
        <>
          <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Tồn tối thiểu riêng từng chi nhánh</h3>
          <p className="muted small" style={{ marginTop: 0 }}>Để trống = dùng mức mặc định ({fmtQty(f.default_min_qty)}). Chi nhánh đông khách nên đặt cao hơn.</p>
          <div className="form-grid">
            {branches.map(b => (
              <Field key={b.id} label={b.name}>
                <input className="input sm" type="number" min={0} placeholder={`mặc định ${fmtQty(f.default_min_qty)}`} disabled={!canMin || !canAct(b.id)}
                  value={mins[String(b.id)] ?? ''} onChange={e => setMins(m => ({ ...m, [String(b.id)]: e.target.value }))} />
              </Field>
            ))}
          </div>
        </>
      )}
    </Modal>
    {merging && item && <MergeModal from={item} items={items} onClose={() => setMerging(false)} onDone={onClose} />}</>
  );
}

/** Gộp mã cũ vào mã mới: chuyển tồn (từng lô), lịch sử phiếu, sổ kho sang mã mới rồi xóa mã cũ (BGĐ) */
function MergeModal({ from, items, onClose, onDone }: { from: Item; items: Item[]; onClose: () => void; onDone: () => void }) {
  const [to, setTo] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const { run, busy } = useAction();
  const t = items.find(i => i.id === to);
  const stock = useRpc<{ branch_name: string; qty: number }[]>('get_item_branches', { item_id: from.id });
  const have = (stock.data ?? []).filter(b => Number(b.qty) > 0);
  const unitDiff = t && t.unit.trim().toLowerCase() !== from.unit.trim().toLowerCase();
  return (
    <Modal title={`Gộp ${from.code} vào mã khác`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" disabled={busy || !t || !sure} onClick={async () => {
        if (await run('merge_item', { from_id: from.id, to_id: to }, `Đã gộp ${from.code} vào ${t!.code} và xóa mã cũ`)) { onClose(); onDone(); }
      }}><Merge size={16} /> Gộp và xóa mã cũ</button>
    </>}>
      <div className="stack">
        <div className="notice"><b>Mã cũ:</b> {from.code} · {from.name} ({from.unit})<br />
          <span className="small">Tồn hiện có: {stock.loading ? '…' : have.length ? have.map(b => `${b.branch_name} ${fmtQty(b.qty)}`).join(', ') : 'không còn tồn'}</span></div>
        <Field label="Gộp vào mã mới"><ItemPicker items={items.filter(i => i.active)} value={to} exclude={[from.id]} placeholder="Gõ tên hoặc mã VT-…" onChange={id => { setTo(id); setSure(false); }} /></Field>
        {t && <>
          {unitDiff && <div className="notice warning">Đơn vị khác nhau: mã cũ tính <b>{from.unit}</b>, mã mới tính <b>{t.unit}</b>. Số lượng chuyển nguyên số: 1 {from.unit} thành 1 {t.unit}.</div>}
          <p className="small" style={{ margin: 0 }}>Toàn bộ tồn ở mọi chi nhánh, các phiếu nhập / xuất / điều chuyển / kiểm kê cũ và sổ kho của <b>{from.code}</b> sẽ chuyển sang <b>{t.code} · {t.name}</b>. Sau đó mã {from.code} bị <b>xóa hẳn</b>, không hoàn tác được.</p>
          <label className="check"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> Tôi đã kiểm tra đúng là cùng một vật tư</label>
        </>}
      </div>
    </Modal>
  );
}

/** Lịch sử giá của 1 vật tư: phiếu nhập có ghi đơn giá + giá gõ tay trong Danh mục */
function PriceHistory({ item }: { item: Item }) {
  const { has } = useApp();
  const { run, busy } = useAction();
  const h = useRpc<PriceHistoryRow[]>('item_price_history', { item_id: item.id });
  return (
    <>
      <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Lịch sử giá vốn</h3>
      {h.loading ? <Loading /> : h.error ? <div className="notice danger">{h.error}</div> : !h.data?.length ? <p className="muted small" style={{ marginTop: 0 }}>Chưa có giá nào.</p> : (
        <div className="table-wrap" style={{ maxHeight: 220 }}><table className="data">
          <thead><tr><th>Ngày</th><th>Nơi nhập</th><th>Nhà cung cấp</th><th className="num">Số lượng</th><th className="num">Giá</th><th style={{ width: 40 }} /></tr></thead>
          <tbody>{h.data.map(r => (
            <tr key={(r.manual ? 'm' : 'r') + r.line_id}><td className="nowrap">{fmtDate(r.receipt_date)} {r.doc_id && <span className="item-code">#{r.doc_id}</span>}</td><td className="small">{r.manual ? <>Nhập tay <span className="item-code">{r.by_name}</span></> : r.branch_name}</td><td className="small">{r.supplier || '—'}</td>
              <td className="num">{r.manual ? '—' : <>{fmtQty(r.input_qty)} {r.input_unit}</>}</td><td className="num"><b>{fmtMoney(r.unit_price)}</b><span className="item-code">/{r.input_unit}</span></td>
              <td>{r.manual && has('inv_catalog_manage') && <button className="btn btn-ghost btn-sm icon-only" disabled={busy} title="Xóa giá gõ nhầm" aria-label="Xóa giá này"
                onClick={() => { if (window.confirm(`Xóa giá ${fmtMoney(r.unit_price)} nhập tay ngày ${fmtDate(r.receipt_date)}?`)) void run('delete_item_price', { id: r.line_id }, 'Đã xóa giá'); }}><Trash2 size={14} /></button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

/** Đổi tên nhóm danh mục (quyền inv_group_manage — mặc định BGĐ) */
function AddGroupModal({ onClose }: { onClose: () => void }) {
  const { reloadSession } = useApp();
  const { run, busy } = useAction();
  const [name, setName] = useState('');
  const save = async () => {
    if (await run('create_group', { name: name.trim() }, `Đã thêm nhóm “${name.trim()}”`)) { await reloadSession(); onClose(); }
  };
  return (
    <Modal title="Thêm nhóm danh mục" size="narrow" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => void save()}>Thêm nhóm</button></>}>
      <Field label="Tên nhóm mới"><input className="input" autoFocus value={name} placeholder="VD: Phòng TV tủ 5D"
        onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) void save(); }} /></Field>
      <p className="small muted" style={{ marginBottom: 0 }}>Nhóm mới xếp cuối danh sách. Gán vật tư vào nhóm khi Thêm / Sửa vật tư.</p>
    </Modal>
  );
}

function GroupsModal({ counts, onClose }: { counts: Map<number | null, number>; onClose: () => void }) {
  const { groups, reloadSession, toast } = useApp();
  const { run, busy } = useAction();
  const [names, setNames] = useState<Record<number, string>>(() => Object.fromEntries(groups.map(g => [g.id, g.name])));
  const changed = groups.filter(g => (names[g.id] ?? '').trim() && names[g.id].trim() !== g.name);
  const save = async () => {
    let n = 0;
    for (const g of changed) if (await run('rename_group', { id: g.id, name: names[g.id].trim() })) n++;
    if (n) { await reloadSession(); toast(`Đã đổi tên ${n} nhóm`, 'success'); }
    if (n === changed.length) onClose();
  };
  return (
    <Modal title="Sửa tên nhóm danh mục" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Đóng</button>
      <button className="btn btn-primary" disabled={busy || !changed.length} onClick={() => void save()}>Lưu {changed.length ? `(${changed.length} nhóm)` : ''}</button>
    </>}>
      <p className="small muted" style={{ marginTop: 0 }}>Đổi tên chỉ thay chữ hiển thị; vật tư trong nhóm giữ nguyên.</p>
      <div className="table-wrap"><table className="data">
        <thead><tr><th style={{ width: 90 }}>Mã</th><th>Tên nhóm</th><th className="num" style={{ width: 90 }}>Số vật tư</th></tr></thead>
        <tbody>{groups.map(g => (
          <tr key={g.id}>
            <td className="mono small">{g.code}</td>
            <td><input className="input sm" style={{ width: '100%', borderColor: names[g.id]?.trim() !== g.name ? 'var(--td-color-primary)' : undefined }}
              value={names[g.id] ?? ''} onChange={e => setNames(v => ({ ...v, [g.id]: e.target.value }))} /></td>
            <td className="num">{counts.get(g.id) ?? 0}</td>
          </tr>))}</tbody>
      </table></div>
    </Modal>
  );
}
