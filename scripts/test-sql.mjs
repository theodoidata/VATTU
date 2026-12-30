// Kiểm thử nghiệp vụ SQL bằng PGlite (Postgres chạy trong Node): npm run test:sql
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const db = new PGlite();
for (const f of ['../src/demo/shim.sql', '../supabase/sql/01_schema.sql', '../supabase/sql/02_functions.sql',
                 '../supabase/sql/03_seed.sql', '../src/demo/sample_items.sql', '../src/demo/test_seed.sql']) {
  try { await db.exec(read(f)); } catch (e) { console.error('LỖI ở', f, '\n', e.message, e.where || ''); process.exit(1); }
}
const U = n => `00000000-0000-0000-0000-00000000000${n}`;
async function call(uid, fn, p = {}) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  const r = await db.query(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]);
  return r.rows[0].r;
}
let pass = 0, fail = 0;
async function ok(name, f) { try { await f(); pass++; console.log('✓', name); } catch (e) { fail++; console.log('✗', name, '—', e.message); } }
async function err(name, f, expect) {
  try { await f(); fail++; console.log('✗', name, '— không báo lỗi'); }
  catch (e) {
    if (!expect || e.message.includes(expect)) { pass++; console.log('✓', name, '→', e.message); }
    else { fail++; console.log('✗', name, '— lỗi khác:', e.message); }
  }
}
async function throws(f) { try { await f(); return false; } catch { return true; } }
const assert = (c, m) => { if (!c) throw new Error(m); };
const item = async code => (await db.query('select id from items where code=$1', [code])).rows[0].id;
const qty = async (b, code) => Number((await db.query(
  'select coalesce(sum(qty),0) q from stock_lots where branch_id=$1 and item_id=(select id from items where code=$2)', [b, code])).rows[0].q);

await ok('get_session BGĐ có đủ quyền', async () => {
  const s = await call(U(1), 'get_session'); assert(s.permissions.length === 23, 'perm ' + s.permissions.length); assert(s.branches.length === 11);
});
await ok('get_session kho Hạ Long', async () => {
  const s = await call(U(3), 'get_session'); assert(s.profile.branch_name === 'Hạ Long'); assert(s.permissions.includes('inv_transfer_approve') && !s.permissions.includes('inv_stocktake_approve'));
});
await err('Tài khoản chưa kích hoạt bị chặn', () => call(U(8), 'get_stock', { branch_id: 5 }), 'chờ BGĐ');
await ok('get_stock Hạ Long', async () => {
  const s = await call(U(3), 'get_stock'); assert(s.length > 5);
  assert(s.every(x => Number(x.qty) > 0 || Number(x.min_qty) > 0), 'mặc định chỉ trả vật tư có tồn / có mức tối thiểu');
  const all = await call(U(3), 'get_stock', { all: true }); assert(all.length > 40 && all.length >= s.length, 'all=true trả cả danh mục ' + all.length + '/' + s.length);
  const m = s.find(x => x.code === 'TT-MEPI'); assert(Number(m.qty) > Number(m.usable_qty), 'có lô hết hạn');
});
await ok('Kho xem tồn chi nhánh khác (view_all)', async () => { const s = await call(U(3), 'get_stock', { branch_id: 1 }); assert(s.length > 0); });
await err('Bác sĩ không xem được chi nhánh khác', () => call(U(4), 'get_stock', { branch_id: 1 }), 'tất cả chi nhánh');
await ok('Tồn 1 vật tư ở mọi chi nhánh', async () => {
  const id = (await call(U(4), 'get_stock')).find(x => Number(x.qty) > 0).id;
  const r = await call(U(4), 'get_item_branches', { item_id: id });
  assert(r.length === 11 && r.some(x => Number(x.qty) > 0) && r.every(x => 'usable' in x && 'min' in x));
});
await err('Chưa kích hoạt không xem tồn chi nhánh', () => call(U(8), 'get_item_branches', { item_id: 1 }), 'chờ BGĐ');
await ok('Ma trận tồn', async () => { const m = await call(U(3), 'get_stock_matrix'); assert(m.length > 0 && m.every(r => Object.keys(r.by_branch).length > 0));
  assert(m.every(r => Object.values(r.by_branch).every(c => Number(c.qty) > 0 || Number(c.min) > 0)), 'chỉ ô có tồn / có tối thiểu'); });

const lido = await item('TT-LIDO');
await ok('Xuất dùng trừ theo lô hết hạn trước', async () => {
  const before = await qty(5, 'TT-LIDO');
  const r = await call(U(4), 'record_usage', { lines: [{ item_id: lido, qty: 3 }] });
  assert((await qty(5, 'TT-LIDO')) === before - 3, 'trừ sai');
  const lots = (await db.query('select lots from usage_lines where doc_id=$1', [r.id])).rows[0].lots;
  const first = (await db.query("select lot_no from stock_lots where branch_id=5 and item_id=$1 and expiry_date>=current_date order by expiry_date limit 1", [lido])).rows[0].lot_no;
  assert(lots[0].lot_no === first, 'không lấy lô sớm nhất');
});
await err('Xuất quá tồn bị chặn', () => call(U(3), 'record_usage', { lines: [{ item_id: lido, qty: 99999 }] }), 'không đủ tồn');
await err('Không xuất dùng lô đã hết hạn', async () => {
  const mepi = await item('TT-MEPI'); const usable = (await call(U(3), 'get_stock')).find(x => x.code === 'TT-MEPI').usable_qty;
  await call(U(3), 'record_usage', { lines: [{ item_id: mepi, qty: Number(usable) + 1 }] });
}, 'không đủ tồn');
await ok('Hủy hết hạn trừ đúng lô hết hạn', async () => {
  const mepi = await item('TT-MEPI'); const lot = (await db.query("select id from stock_lots where lot_no='MP2301'")).rows[0].id;
  await call(U(3), 'record_usage', { lines: [{ item_id: mepi, qty: 12, reason: 'Hủy hết hạn', lot_id: lot }] });
  assert(Number((await db.query('select qty from stock_lots where id=$1', [lot])).rows[0].qty) === 0);
});
await err('Bác sĩ ghi xuất chi nhánh khác bị chặn', () => call(U(4), 'record_usage', { branch_id: 1, lines: [{ item_id: lido, qty: 1 }] }), 'chi nhánh của mình');
await err('Kho không có quyền hủy phiếu', async () => {
  const d = (await db.query('select id from usage_docs where branch_id=5 order by id desc limit 1')).rows[0].id;
  await call(U(3), 'void_usage', { id: d, reason: 'x' });
}, 'Hủy phiếu');
await ok('Quản lý hủy phiếu → hoàn tồn', async () => {
  const before = await qty(5, 'TT-LIDO');
  const r = await call(U(3), 'record_usage', { lines: [{ item_id: lido, qty: 2 }] });
  await call(U(2), 'void_usage', { id: r.id, reason: 'Ghi nhầm' });
  assert((await qty(5, 'TT-LIDO')) === before, 'không hoàn');
});
await ok('Nhập kho theo hộp được quy đổi', async () => {
  const before = await qty(5, 'TT-LIDO');
  await call(U(3), 'record_receipt', { lines: [{ item_id: lido, qty: 2, unit_mode: 'purchase', lot_no: 'LD9999', expiry_date: '2028-12-31' }] });
  assert((await qty(5, 'TT-LIDO')) === before + 100, 'quy đổi sai');
});
await err('Nhập thiếu số lô bị chặn', () => call(U(3), 'record_receipt', { lines: [{ item_id: lido, qty: 1 }] }), 'số lô');

await ok('Quy trình điều chuyển 4 bước + phân quyền từng bước', async () => {
  const arti = await item('TT-ARTI');
  const a0 = await qty(8, 'TT-ARTI'), b0 = await qty(5, 'TT-ARTI');
  const t = await call(U(6), 'create_transfer', { from_branch_id: 5, lines: [{ item_id: arti, qty: 10 }] });
  assert(t.status === 'pending' && t.code.startsWith('DC'));
  assert(await throws(() => call(U(6), 'transfer_action', { id: t.id, action: 'approve' })), 'kho Mạo Khê không duyệt thay Hạ Long');
  assert(await throws(() => call(U(5), 'transfer_action', { id: t.id, action: 'approve' })), 'QL Mạo Khê không duyệt thay Hạ Long');
  const extraItem = (await db.query("select i.id from items i join stock_lots l on l.item_id=i.id and l.branch_id=5 and l.qty >= 2 and (l.expiry_date is null or l.expiry_date > current_date) where i.active and i.id <> all($1::int[]) limit 1", [t.lines.map(x => x.item_id)])).rows[0].id;
  assert(await throws(() => call(U(3), 'transfer_action', { id: t.id, action: 'approve', add_lines: [{ item_id: t.lines[0].item_id, qty: 1 }] })), 'bổ sung trùng dòng');
  assert(await throws(() => call(U(3), 'transfer_action', { id: t.id, action: 'approve', add_lines: [{ item_id: extraItem, qty: 99999 }] })), 'bổ sung quá tồn');
  assert(Number((await db.query('select count(*) c from transfer_lines where transfer_id=$1', [t.id])).rows[0].c) === t.lines.length, 'lỗi mà vẫn thêm dòng');
  const ap = await call(U(3), 'transfer_action', { id: t.id, action: 'approve', lines: [{ line_id: t.lines[0].id, qty_approved: 8 }], add_lines: [{ item_id: extraItem, qty: 2 }] });
  const added = (await db.query('select qty_requested, qty_approved from transfer_lines where transfer_id=$1 and item_id=$2', [t.id, extraItem])).rows[0];
  assert(added && Number(added.qty_requested) === 2 && Number(added.qty_approved) === 2, 'dòng bổ sung');
  assert(/Bên cấp bổ sung/.test((await db.query('select note from transfers where id=$1', [t.id])).rows[0].note), 'ghi chú bổ sung');
  assert(ap.status === 'approved' && Number(ap.lines[0].qty_approved) === 8);
  await call(U(3), 'transfer_action', { id: t.id, action: 'ship' });
  assert((await qty(5, 'TT-ARTI')) === b0 - 8, 'chưa trừ B');
  assert(await throws(() => call(U(3), 'transfer_action', { id: t.id, action: 'receive' })), 'B không được tự nhận');
  await call(U(6), 'transfer_action', { id: t.id, action: 'receive' });
  assert((await qty(8, 'TT-ARTI')) === a0 + 8, 'chưa cộng A');
});
await err('Không tự xin hàng chính mình', () => call(U(6), 'create_transfer', { from_branch_id: 8, lines: [{ item_id: lido, qty: 1 }] }), 'khác');
await ok('Danh sách điều chuyển đúng chi nhánh', async () => {
  const l = await call(U(6), 'list_transfers'); assert(l.length > 0 && l.every(t => t.from_branch_id === 8 || t.to_branch_id === 8));
  const all = await call(U(1), 'list_transfers'); assert(all.length > l.length);
});

await ok('Kiểm kê: tạo → đếm → nộp → chốt điều chỉnh tồn', async () => {
  const st = await call(U(6), 'create_stocktake', { group_id: 2 });
  const d = await call(U(6), 'get_stocktake', { id: st.id });
  assert(d.lines.length > 0);
  const l0 = d.lines[0];
  const lines = d.lines.map((l, i) => ({ id: l.id, counted_qty: i === 0 ? Number(l.system_qty) - 1 : Number(l.system_qty) }));
  await call(U(6), 'save_stocktake', { id: st.id, lines, submit: true });
  assert(await throws(() => call(U(6), 'stocktake_action', { id: st.id, action: 'approve' })), 'kho không chốt được');
  const q = async () => Number((await db.query("select coalesce(sum(qty),0) q from stock_lots where branch_id=8 and item_id=$1", [l0.item_id])).rows[0].q);
  const before = await q();
  await call(U(5), 'stocktake_action', { id: st.id, action: 'approve' });
  const after = await q();
  assert(after === before - 1, `điều chỉnh sai ${before} → ${after}`);
  // Chốt nhầm → mở lại: tồn trở về như trước khi chốt, dòng để trống lúc nộp trở lại trống
  await db.query("update stocktake_lines set counted_qty = 0, note = 'Không tìm thấy (để trống khi nộp)' where id = $1", [d.lines.at(-1).id]);
  assert(await throws(() => call(U(6), 'stocktake_action', { id: st.id, action: 'unlock' })), 'kho không mở lại được');
  await call(U(5), 'stocktake_action', { id: st.id, action: 'unlock' });
  assert(await q() === before, 'chưa trả tồn');
  const d2 = await call(U(6), 'get_stocktake', { id: st.id });
  assert(d2.status === 'draft' && d2.lines.at(-1).counted_qty == null && Number(d2.lines[0].counted_qty) === Number(l0.system_qty) - 1, 'trạng thái / số đếm sau mở lại');
  await call(U(6), 'save_stocktake', { id: st.id, lines: [{ id: l0.id, counted_qty: Number(l0.system_qty) - 2 }], submit: true });
  await call(U(1), 'stocktake_action', { id: st.id, action: 'approve' });
  assert(await q() === before - 2, 'chốt lại sai');
  await call(U(1), 'stocktake_action', { id: st.id, action: 'unlock' });
  assert(await q() === before, 'mở lại lần 2 chưa trả đúng');
  await call(U(1), 'save_stocktake', { id: st.id, submit: true }); await call(U(1), 'stocktake_action', { id: st.id, action: 'approve' });
});

await ok('Đổi tên / đơn vị vật tư (BGĐ)', async () => {
  const id = await item('TT-LIDO');
  const r = await call(U(1), 'update_item_basic', { id, name: 'Lidocain 2% (đổi tên)', unit: 'ống' });
  assert(r.name === 'Lidocain 2% (đổi tên)' && r.unit === 'ống');
});
await err('Kho không được đổi tên vật tư', async () => call(U(3), 'update_item_basic', { id: await item('TT-LIDO'), name: 'x' }), 'quyền');
await err('Không cho tên rỗng', async () => call(U(1), 'update_item_basic', { id: await item('TT-LIDO'), name: '  ' }), 'không được để trống');

await ok('Tách đơn vị lẻ: 1 gói = 10 miếng, tồn/tối thiểu/lịch sử nhân 10', async () => {
  const id = await item('TH-BONG');
  const q = async () => Number((await db.query('select coalesce(sum(qty),0) q from stock_lots where branch_id=5 and item_id=$1', [id])).rows[0].q);
  await call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 4, unit_mode: 'base' }] });
  const before = await q();
  const mins0 = Number((await db.query('select default_min_qty m from items where id=$1', [id])).rows[0].m);
  assert(await throws(() => call(U(3), 'set_item_conversion', { item_id: id, small_unit: 'miếng', factor: 10 })), 'kho không được tách');
  const r = await call(U(1), 'set_item_conversion', { item_id: id, small_unit: 'miếng', factor: 10 });
  assert(r.unit === 'miếng' && r.purchase_unit === 'gói' && Number(r.purchase_factor) === 10, 'quy đổi sai');
  assert(await q() === before * 10, `tồn ${before} phải thành ${before * 10}, đang ${await q()}`);
  assert(Number((await db.query('select default_min_qty m from items where id=$1', [id])).rows[0].m) === mins0 * 10, 'tối thiểu chưa nhân');
  const ln = (await db.query('select qty, input_qty, input_unit from receipt_lines where item_id=$1 order by id desc limit 1', [id])).rows[0];
  assert(Number(ln.qty) === 40 && Number(ln.input_qty) === 4 && ln.input_unit === 'gói', 'phiếu nhập cũ: ' + JSON.stringify(ln));
  const mv = Number((await db.query('select coalesce(sum(qty_change),0) s from movements where branch_id=5 and item_id=$1', [id])).rows[0].s);
  assert(mv === await q(), `sổ kho ${mv} phải khớp tồn`);
  assert(await throws(() => call(U(1), 'set_item_conversion', { item_id: id, small_unit: 'sợi', factor: 5 })), 'tách lần 2 phải báo');
  // nhập 1 gói (đơn vị nhập) → cộng 10 miếng
  await call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 1, unit_mode: 'purchase' }] });
  assert(await q() === before * 10 + 10, 'nhập 1 gói phải cộng 10 miếng');
});
await err('Số quy đổi phải nguyên ≥ 2', async () => call(U(1), 'set_item_conversion', { item_id: await item('TH-GAC'), small_unit: 'x', factor: 1.5 }), 'đã có quy đổi');

await ok('BGĐ đổi tên nhóm danh mục', async () => {
  const g = (await db.query("select id from item_groups order by id limit 1")).rows[0].id;
  const r = await call(U(1), 'rename_group', { id: g, name: 'Nhóm đổi tên' });
  assert(r.name === 'Nhóm đổi tên', 'chưa đổi tên');
  const s = await call(U(1), 'get_session');
  assert(s.groups.some(x => x.name === 'Nhóm đổi tên'), 'session chưa có tên mới');
});
await err('Quản lý chi nhánh không đổi tên nhóm được', async () => call(U(2), 'rename_group', { id: 1, name: 'x' }), 'quyền');

await ok('Xin hàng khi Kho tổng hết: phiếu đánh dấu Chờ hàng về, nhập hàng xong thì hết đánh dấu', async () => {
  const id = await item('TH-BONG');
  const have = Number((await call(U(1), 'get_stock', { branch_id: 1, all: true })).find(x => x.id === id)?.usable_qty ?? 0);
  const t = await call(U(3), 'create_transfer', { to_branch_id: 5, from_branch_id: 1, lines: [{ item_id: id, qty: have + 7 }] });
  assert(t.awaiting_stock === true, 'phải đánh dấu chờ hàng về');
  assert(Number(t.lines[0].src_usable) === have, 'src_usable sai ' + t.lines[0].src_usable);
  await call(U(1), 'record_receipt', { branch_id: 1, lines: [{ item_id: id, qty: 7, unit_mode: 'base' }] });
  const t2 = (await call(U(1), 'list_transfers', { status: ['pending'] })).find(x => x.id === t.id);
  assert(t2.awaiting_stock === false, 'nhập đủ rồi vẫn còn đánh dấu');
  await call(U(3), 'transfer_action', { id: t.id, action: 'cancel' });
});

await ok('Sửa phiếu nhập: tăng / giảm / bỏ dòng, tồn điều chỉnh theo chênh lệch', async () => {
  const a = await item('TT-LIDO'), b = await item('TT-MEPI');
  const r = await call(U(2), 'record_receipt', { branch_id: 5, supplier: 'NCC A', lines: [
    { item_id: a, qty: 5, unit_mode: 'base', lot_no: 'SUA1', expiry_date: '2030-01-01' },
    { item_id: b, qty: 4, unit_mode: 'base', lot_no: 'SUA2', expiry_date: '2030-01-01' }] });
  const docId = r.id ?? r.doc_id ?? (await db.query('select max(id) id from receipt_docs')).rows[0].id;
  const lot = async (code, lotNo) => Number((await db.query("select coalesce(sum(qty),0) q from stock_lots where branch_id=5 and lot_no=$1 and item_id=(select id from items where code=$2)", [lotNo, code])).rows[0].q);
  assert(await lot('TT-LIDO', 'SUA1') === 5 && await lot('TT-MEPI', 'SUA2') === 4, 'nhập ban đầu sai');
  assert(await throws(() => call(U(2), 'edit_receipt', { id: docId, lines: [] })), 'QL chi nhánh không được sửa');
  await call(U(1), 'edit_receipt', { id: docId, supplier: 'NCC B', lines: [{ item_id: a, qty: 8, unit_mode: 'base', lot_no: 'SUA1', expiry_date: '2030-01-01' }] });
  assert(await lot('TT-LIDO', 'SUA1') === 8, 'tăng 5 → 8 chưa đúng');
  assert(await lot('TT-MEPI', 'SUA2') === 0, 'bỏ dòng phải trừ hết lô SUA2');
  const sum = (await call(U(1), 'list_receipts', { branch_id: 5 })).find(x => x.id === docId);
  assert(sum.lines === undefined && Number(sum.line_count) === 1 && sum.preview, 'danh sách phải là bản tóm tắt');
  const d = (await call(U(1), 'list_receipts', { id: docId }))[0];
  assert(d.supplier === 'NCC B' && d.lines.length === 1 && d.updated_by_name, 'phiếu chưa cập nhật');
  // dùng bớt 7 rồi giảm phiếu về 1 → kho chỉ còn 1, giảm 7 là không được
  await call(U(3), 'record_usage', { branch_id: 5, lines: [{ item_id: a, qty: 7, reason: 'Điều trị', lot_id: (await db.query("select id from stock_lots where branch_id=5 and lot_no='SUA1'")).rows[0].id }] });
  assert(await throws(() => call(U(1), 'edit_receipt', { id: docId, lines: [{ item_id: a, qty: 1, unit_mode: 'base', lot_no: 'SUA1', expiry_date: '2030-01-01' }] })), 'giảm quá số còn phải báo lỗi');
  assert(await lot('TT-LIDO', 'SUA1') === 1, 'lỗi giữa chừng không được làm đổi tồn');
});

await ok('Xóa phiếu nhập: trừ lại tồn; lô đã dùng thì không xóa được', async () => {
  const id = await item('TT-MEPI');
  const lot = async n => Number((await db.query("select coalesce(sum(qty),0) q from stock_lots where branch_id=5 and lot_no=$1", [n])).rows[0].q);
  const r1 = await call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 6, unit_mode: 'base', lot_no: 'XOA1', expiry_date: '2031-01-01' }] });
  const d1 = r1.id ?? r1.doc_id ?? (await db.query('select max(id) id from receipt_docs')).rows[0].id;
  assert(await lot('XOA1') === 6, 'nhập chưa đúng');
  assert(await throws(() => call(U(2), 'delete_receipt', { id: d1 })), 'QL chi nhánh không được xóa');
  await call(U(1), 'delete_receipt', { id: d1, reason: 'nhập nhầm' });
  assert(await lot('XOA1') === 0, 'xóa phiếu phải trừ hết lô');
  assert((await db.query('select count(*) c from receipt_docs where id=$1', [d1])).rows[0].c == 0, 'phiếu vẫn còn');
  const r2 = await call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 4, unit_mode: 'base', lot_no: 'XOA2', expiry_date: '2031-01-01' }] });
  const d2 = r2.id ?? r2.doc_id ?? (await db.query('select max(id) id from receipt_docs')).rows[0].id;
  await call(U(3), 'record_usage', { branch_id: 5, lines: [{ item_id: id, qty: 1, reason: 'Điều trị', lot_id: (await db.query("select id from stock_lots where branch_id=5 and lot_no='XOA2'")).rows[0].id }] });
  assert(await throws(() => call(U(1), 'delete_receipt', { id: d2 })), 'lô đã dùng phải báo lỗi');
  assert(await lot('XOA2') === 3, 'lỗi thì tồn giữ nguyên');
});

await ok('Cấp hàng chủ động: Hạ Long cấp cho Mạo Khê, trừ kho ngay, Mạo Khê nhận', async () => {
  const s = (await call(U(3), 'get_stock')).find(x => Number(x.usable_qty) >= 3 && !x.lots.some(l => l.expiry_date && l.expiry_date < '2000'));
  const hl0 = Number(s.qty); const mk0 = Number((await db.query('select coalesce(sum(qty),0) q from stock_lots where branch_id=8 and item_id=$1', [s.id])).rows[0].q);
  const t = await call(U(3), 'push_transfer', { to_branch_id: 8, note: 'bổ sung', lines: [{ item_id: s.id, qty: 3 }] });
  assert(t.kind === 'push' && t.status === 'shipped', 'phải gửi ngay: ' + t.status);
  const hl1 = Number((await call(U(3), 'get_stock', { all: true })).find(x => x.id === s.id).qty);
  assert(hl1 === hl0 - 3, `kho cấp chưa trừ ${hl0} → ${hl1}`);
  await call(U(6), 'transfer_action', { id: t.id, action: 'receive' });
  const mk1 = Number((await db.query('select coalesce(sum(qty),0) q from stock_lots where branch_id=8 and item_id=$1', [s.id])).rows[0].q);
  assert(mk1 === mk0 + 3, `kho nhận sai ${mk0} → ${mk1}`);
});
await err('Bác sĩ không cấp hàng chủ động được', () => call(U(4), 'push_transfer', { to_branch_id: 8, lines: [{ item_id: 1, qty: 1 }] }), 'quyền');
await err('Không cấp quá số còn dùng được', async () => {
  const s = (await call(U(3), 'get_stock')).find(x => Number(x.usable_qty) > 0);
  await call(U(3), 'push_transfer', { to_branch_id: 8, lines: [{ item_id: s.id, qty: Number(s.usable_qty) + 100 }] });
}, 'không đủ cấp');

await ok('Nhận thiếu: chỉ cộng số thực nhận, bắt buộc ghi lý do, đánh dấu thiếu', async () => {
  const s = (await call(U(3), 'get_stock')).find(x => Number(x.usable_qty) >= 4);
  const mk = async () => Number((await db.query('select coalesce(sum(qty),0) q from stock_lots where branch_id=8 and item_id=$1', [s.id])).rows[0].q);
  const before = await mk();
  const t = await call(U(3), 'push_transfer', { to_branch_id: 8, lines: [{ item_id: s.id, qty: 4 }] });
  const lines = [{ line_id: t.lines[0].id, qty_received: 1 }];
  assert(await throws(() => call(U(6), 'transfer_action', { id: t.id, action: 'receive', lines })), 'thiếu mà không ghi lý do phải báo lỗi');
  assert(await throws(() => call(U(6), 'transfer_action', { id: t.id, action: 'receive', lines: [{ line_id: t.lines[0].id, qty_received: 9 }], reason: 'x' })), 'nhận quá số gửi phải báo lỗi');
  const r = await call(U(6), 'transfer_action', { id: t.id, action: 'receive', lines, reason: 'rơi vỡ khi vận chuyển' });
  assert(r.status === 'received' && r.has_shortage && Number(r.lines[0].qty_received) === 1, 'chưa đánh dấu nhận thiếu');
  assert(r.receive_note.includes('thiếu 3'), 'ghi chú chưa có phần thiếu: ' + r.receive_note);
  assert(await mk() === before + 1, 'chỉ được cộng 1');
});

await ok('Kiểm kê: nộp khi còn dòng trống → dòng trống tính là 0', async () => {
  const st = await call(U(6), 'create_stocktake', { group_id: 2 });
  const d = await call(U(6), 'get_stocktake', { id: st.id });
  assert(d.lines.length > 1);
  await call(U(6), 'save_stocktake', { id: st.id, lines: [{ id: d.lines[0].id, counted_qty: 1 }], submit: true });
  const d2 = await call(U(6), 'get_stocktake', { id: st.id });
  assert(d2.status === 'submitted' && d2.lines.every(l => l.counted_qty !== null));
  assert(d2.lines.filter(l => l.id !== d.lines[0].id).every(l => Number(l.counted_qty) === 0), 'dòng trống phải = 0');
  await call(U(5), 'stocktake_action', { id: st.id, action: 'cancel' });
});

await ok('Báo cáo xuất dùng / điều chuyển', async () => {
  const u = await call(U(2), 'report_usage', {}); assert(u.length > 0 && u.every(r => r.branch_id === 5));
  const ua = await call(U(1), 'report_usage', {}); assert(new Set(ua.map(r => r.branch_id)).size === 11);
  const t = await call(U(2), 'report_transfers', {}); assert(t.length > 0);
  const s = await call(U(1), 'report_stock', {}); assert(s[0].by_branch);
});
await err('Kho không xem báo cáo chi nhánh khác', () => call(U(3), 'report_usage', { branch_id: 1 }), 'tất cả chi nhánh');

await ok('Phân quyền: tắt theo vị trí, bật riêng từng người', async () => {
  await call(U(1), 'admin_set_department_permissions', { department_id: 4, permissions: [{ key: 'inv_usage_create', enabled: false }] });
  assert(await throws(() => call(U(4), 'record_usage', { lines: [{ item_id: lido, qty: 1 }] })), 'vẫn xuất được');
  await call(U(1), 'admin_set_user_permissions', { user_id: U(4), overrides: [{ key: 'inv_usage_create', enabled: true }] });
  await call(U(4), 'record_usage', { lines: [{ item_id: lido, qty: 1 }] });
  await call(U(1), 'admin_set_department_permissions', { department_id: 4, permissions: [{ key: 'inv_usage_create', enabled: true }] });
  await call(U(1), 'admin_set_user_permissions', { user_id: U(4), overrides: [{ key: 'inv_usage_create', enabled: null }] });
});
await err('Không thể tắt quyền phân quyền cuối cùng', () => call(U(1), 'admin_set_department_permissions',
  { department_id: 1, permissions: [{ key: 'admin_permissions', enabled: false }] }), 'ít nhất một');
await ok('Kích hoạt nhân viên mới', async () => {
  await call(U(1), 'admin_update_user', { id: U(8), department_id: 3, branch_id: 2, active: true });
  const s = await call(U(8), 'get_session'); assert(s.profile.branch_name === 'Móng Cái');
});
await ok('Danh mục + tồn tối thiểu riêng chi nhánh', async () => {
  const r = await call(U(1), 'save_item', { code: 'th-test', name: 'Vật tư thử', unit: 'cái', group_id: 1, default_min_qty: 5 });
  await call(U(2), 'save_min_qty', { item_id: r.id, branch_id: 5, min_qty: 9 });
  const s = (await call(U(2), 'get_stock')).find(x => x.id === r.id); assert(Number(s.min_qty) === 9 && s.min_is_custom);
});
await err('QL Hạ Long không đặt tối thiểu cho Mạo Khê', () => call(U(2), 'save_min_qty', { item_id: 1, branch_id: 8, min_qty: 1 }), 'chi nhánh của mình');
await err('Không ẩn được chi nhánh còn tồn', () => call(U(1), 'admin_save_branch', { id: 5, name: 'Hạ Long', active: false }), 'còn tồn');
await err('Kho Hạ Long không quản lý chi nhánh', () => call(U(3), 'admin_list_branches'), '');
await ok('BGĐ đổi tên + ẩn chi nhánh trống rồi hiện lại', async () => {
  await db.query("insert into branches (id, code, name, sort_order) values (99, 'TT', 'Chi nhánh thử', 99)");
  const list = await call(U(1), 'admin_list_branches');
  const b = list.find(x => x.code !== 'KT' && Number(x.stock_items) === 0 && Number(x.user_count) === 0 && Number(x.open_transfers) === 0);
  assert(b, 'không có chi nhánh trống để thử');
  const n = (await call(U(1), 'get_session')).branches.length;
  await call(U(1), 'admin_save_branch', { id: b.id, name: b.name + ' cũ', active: false });
  const s = await call(U(1), 'get_session'); assert(s.branches.length === n - 1 && !s.branches.some(x => x.id === b.id), 'vẫn hiện');
  const m = await call(U(1), 'get_item_branches', { item_id: 1 });
  assert(!JSON.stringify(m).includes(b.name + ' cũ'), 'chi tiết vật tư vẫn có');
  await call(U(1), 'admin_save_branch', { id: b.id, name: b.name, active: true });
  assert((await call(U(1), 'get_session')).branches.length === n);
});
await err('Kho Hạ Long không xóa được phiếu', async () => {
  const id = (await db.query('select id from transfers limit 1')).rows[0].id;
  return call(U(3), 'delete_doc', { type: 'transfer', id });
}, 'Xóa hẳn phiếu');
await ok('BGĐ xóa phiếu xuất dùng → tồn trả lại', async () => {
  const it = (await db.query('select l.item_id, i.code from stock_lots l join items i on i.id=l.item_id where l.branch_id=5 and l.qty>=2 limit 1')).rows[0];
  const q0 = await qty(5, it.code);
  const u = await call(U(3), 'record_usage', { branch_id: 5, lines: [{ item_id: it.item_id, qty: 2, reason: 'Điều trị' }] });
  assert(await qty(5, it.code) === q0 - 2, 'chưa trừ');
  await call(U(1), 'delete_doc', { type: 'usage', id: u.id ?? u.doc_id, reason: 'thử' });
  assert(await qty(5, it.code) === q0, 'chưa trả lại');
  assert(Number((await db.query('select count(*) c from usage_docs where id=$1', [u.id ?? u.doc_id])).rows[0].c) === 0, 'phiếu còn');
});
await ok('BGĐ xóa mọi phiếu điều chuyển + kiểm kê (trạng thái bất kỳ) → sổ phiếu về 0', async () => {
  for (const [type, table] of [['transfer', 'transfers'], ['stocktake', 'stocktakes']]) {
    const ids = (await db.query(`select id from ${table} order by id desc`)).rows.map(r => r.id);
    for (const id of ids) {
      try { await call(U(1), 'delete_doc', { type, id }); } catch (e) { if (!/không xóa được/.test(e.message)) throw e; continue; }
      const net = Number((await db.query('select coalesce(sum(qty_change),0) s from movements where doc_type=$1 and doc_id=$2', [type, id])).rows[0].s);
      assert(net === 0, `${type} #${id} còn lệch ${net}`);
    }
  }
});
await ok('Gộp mã cũ vào mã mới: chuyển tồn, lịch sử, xóa mã cũ', async () => {
  const lots = (await db.query("select l.item_id, i.code, l.branch_id, l.lot_no, l.expiry_date, l.qty from stock_lots l join items i on i.id=l.item_id where l.qty > 0 and l.branch_id=1 order by l.id limit 1")).rows[0];
  const total0 = Number((await db.query('select sum(qty) s from stock_lots')).rows[0].s);
  const n = await call(U(1), 'save_item', { name: 'Mã mới gộp thử', unit: 'cái', group_id: 1 });
  // mã mới đã có sẵn 1 lô trùng (cùng chi nhánh / số lô / hạn) để thử cộng dồn
  await call(U(1), 'record_receipt', { branch_id: 1, lines: [{ item_id: n.id, qty: 3, unit_mode: 'base', lot_no: lots.lot_no, expiry_date: lots.expiry_date }] });
  const u = await call(U(1), 'record_usage', { branch_id: 1, lines: [{ item_id: lots.item_id, qty: 1, reason: 'Điều trị' }] });
  const oldQty = Number((await db.query('select coalesce(sum(qty),0) s from stock_lots where item_id=$1', [lots.item_id])).rows[0].s);
  assert(await throws(() => call(U(2), 'merge_item', { from_id: lots.item_id, to_id: n.id })), 'QL không được gộp');
  assert(await throws(() => call(U(1), 'merge_item', { from_id: n.id, to_id: n.id })), 'gộp chính nó');
  await call(U(1), 'merge_item', { from_id: lots.item_id, to_id: n.id });
  assert(Number((await db.query('select count(*) c from items where id=$1', [lots.item_id])).rows[0].c) === 0, 'mã cũ còn');
  const newQty = Number((await db.query('select sum(qty) s from stock_lots where item_id=$1', [n.id])).rows[0].s);
  assert(newQty === oldQty + 3, `tồn mới ${newQty} ≠ ${oldQty}+3`);
  assert(Number((await db.query('select sum(qty) s from stock_lots')).rows[0].s) === total0 + 3 - 1, 'tổng tồn đổi');
  const bad = (await db.query("select count(*) c from stock_lots where item_id=$1 and branch_id=1 group by lot_no, coalesce(expiry_date,'9999-12-31') having count(*)>1", [n.id])).rows;
  assert(!bad.length, 'trùng lô');
  const mv = (await db.query('select l.item_id = m.item_id ok from movements m join stock_lots l on l.id = m.lot_id where m.item_id=$1', [n.id])).rows;
  assert(mv.length && mv.every(r => r.ok), 'sổ kho lệch lô');
  // phiếu xuất cũ giờ thuộc mã mới, xóa phiếu vẫn trả tồn đúng
  await call(U(1), 'delete_doc', { type: 'usage', id: u.id ?? u.doc_id });
  assert(Number((await db.query('select sum(qty) s from stock_lots where item_id=$1', [n.id])).rows[0].s) === newQty + 1, 'xóa phiếu sau gộp');
});
await ok('Nhập kho vật tư mới gõ tay → tự tạo danh mục + tồn; xóa danh mục khi không còn phiếu', async () => {
  const r = await call(U(2), 'record_receipt', { branch_id: 5, lines: [
    { item_id: null, new_item: { name: '  Vật tư  thử mới ', unit: 'cái' }, qty: 7, unit_mode: 'base' },
    { item_id: null, new_item: { name: 'vật tư thử mới', unit: 'cái' }, qty: 3, unit_mode: 'base' }] });
  const it = (await db.query("select id, code from items where name = 'Vật tư thử mới'")).rows;
  assert(it.length === 1, 'tạo ' + it.length + ' vật tư (phải gộp trùng tên)');
  assert(/^VT-\d{4}$/.test(it[0].code), 'mã ' + it[0].code);
  assert(await qty(5, it[0].code) === 10, 'tồn ' + await qty(5, it[0].code));
  let msg = ''; try { await call(U(1), 'delete_item', { id: it[0].id }); } catch (e) { msg = e.message; }
  assert(/phiếu nhập #/.test(msg), 'phải chặn: ' + msg);
  await call(U(1), 'delete_doc', { type: 'receipt', id: r.id });
  await call(U(1), 'delete_item', { id: it[0].id });
  assert(Number((await db.query('select count(*) c from items where id=$1', [it[0].id])).rows[0].c) === 0, 'chưa xóa');
});
await err('Nhập vật tư mới thiếu đơn vị', () => call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: null, new_item: { name: 'ABC' }, qty: 1 }] }), 'đơn vị');
await ok('Thêm vật tư ở Danh mục để trống mã → tự tạo mã VT-xxxx', async () => {
  const a = await call(U(1), 'save_item', { code: '', name: 'Vật tư tự mã A', unit: 'cái' });
  const b = await call(U(1), 'save_item', { code: '', name: 'Vật tư tự mã B', unit: 'cái' });
  const codes = (await db.query('select code from items where id = any($1) order by id', [[a.id, b.id]])).rows.map(r => r.code);
  assert(/^VT-\d{4}$/.test(codes[0]) && codes[0] !== codes[1], codes.join(','));
});
await ok('BGĐ thêm nhóm mới; trùng tên bị chặn', async () => {
  const g = await call(U(1), 'create_group', { name: 'Nhóm thử  mới' });
  assert(g.name === 'Nhóm thử mới' && /^N\d{2,}$/.test(g.code), JSON.stringify(g));
  assert((await call(U(1), 'get_session')).groups.some(x => x.id === g.id), 'chưa có trong session');
  let m = ''; try { await call(U(1), 'create_group', { name: 'nhóm thử mới' }); } catch (e) { m = e.message; }
  assert(/Đã có nhóm/.test(m), m);
});
await err('Kho Hạ Long không thêm nhóm', () => call(U(3), 'create_group', { name: 'X' }), 'Sửa tên nhóm');
await ok('Phiếu nhập có đơn giá → thành tiền + tổng tiền; sửa phiếu giữ đơn giá', async () => {
  const id = (await db.query('select id from items where not track_lot and purchase_unit is null and active order by id limit 1')).rows[0].id;
  const r = await call(U(2), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 3, unit_mode: 'base', unit_price: 125000 }] });
  let d = (await call(U(2), 'list_receipts', { id: r.id }))[0];
  assert(Number(d.total_amount) === 375000, 'tổng ' + d.total_amount);
  assert(Number(d.lines[0].amount) === 375000 && Number(d.lines[0].unit_price) === 125000, JSON.stringify(d.lines[0]));
  await call(U(1), 'edit_receipt', { id: r.id, lines: [{ item_id: id, qty: 4, unit_mode: 'base', unit_price: 100000 }] });
  d = (await call(U(1), 'list_receipts', { id: r.id }))[0];
  assert(Number(d.total_amount) === 400000, 'sau sửa ' + d.total_amount);
});
await ok('Giá nhập gần nhất + lịch sử giá trong danh mục (kể cả quy đổi hộp)', async () => {
  const id = (await db.query("insert into items (code, name, unit, purchase_unit, purchase_factor) values ('GIA-1', 'Vật tư thử giá', 'cái', 'hộp', 10) returning id")).rows[0].id;
  const rec = (date, unit_mode, unit_price, supplier) => call(U(1), 'record_receipt', { branch_id: 9, receipt_date: date, supplier, lines: [{ item_id: id, qty: 2, unit_mode, unit_price }] });
  await rec('2026-01-10', 'purchase', 500000, 'NCC mới');
  await rec('2026-01-05', 'purchase', 400000, 'NCC cũ');   // ghi sau nhưng ngày cũ hơn
  await rec('2026-01-12', 'base', null, 'Không giá');      // phiếu không giá thì bỏ qua
  let x = (await call(U(1), 'list_prices', {}))[String(id)];
  assert(Number(x.base_price) === 50000 && x.supplier === 'NCC mới', JSON.stringify(x));
  const h = await call(U(1), 'item_price_history', { item_id: id });
  assert(h.length === 2 && Number(h[0].unit_price) === 500000 && h[0].input_unit === 'hộp', JSON.stringify(h));
  await rec('2026-01-15', 'base', 60000, 'NCC lẻ');
  x = (await call(U(1), 'list_prices', {}))[String(id)];
  assert(Number(x.base_price) === 60000, JSON.stringify(x));
  for (const f of ['list_prices', 'item_price_history']) assert(await throws(() => call(U(2), f, { item_id: id })), 'chi nhánh không được xem giá: ' + f);
  assert((await db.query("select enabled from department_permissions dp join departments d on d.id=dp.department_id where d.code='KETOAN' and permission_key='inv_price_view'")).rows[0].enabled, 'kế toán phải có quyền');
});
await ok('Giá vốn gõ tay trong danh mục: hàng loạt, theo hộp, phiếu mới hơn thì thắng, xóa giá nhầm', async () => {
  const mk = async (code, pu, f) => (await db.query('insert into items (code, name, unit, purchase_unit, purchase_factor) values ($1, $1, $2, $3, $4) returning id', [code, 'cái', pu, f])).rows[0].id;
  const a = await mk('GV-1', 'hộp', 3), b = await mk('GV-2', null, 1);
  const get = async id => (await call(U(1), 'list_prices', {}))[String(id)];
  await call(U(1), 'record_receipt', { branch_id: 9, receipt_date: '2026-01-10', lines: [{ item_id: a, qty: 1, unit_mode: 'purchase', unit_price: 90000 }] });
  assert((await call(U(1), 'save_item_prices', { lines: [{ item_id: a, unit_price: 100000 }, { item_id: b, unit_price: 7000 }] })).count === 2, 'count');
  let x = await get(a);
  assert(x.manual && Math.round(Number(x.base_price) * 3) === 100000, JSON.stringify(x));
  assert(Number((await get(b)).base_price) === 7000, 'b');
  await call(U(1), 'record_receipt', { branch_id: 9, lines: [{ item_id: b, qty: 1, unit_mode: 'base', unit_price: 8000 }] });
  x = await get(b); assert(!x.manual && Number(x.base_price) === 8000, 'phiếu mới hơn ' + JSON.stringify(x));
  const h = await call(U(1), 'item_price_history', { item_id: a });
  assert(h.length === 2 && h[0].manual && h[0].input_unit === 'hộp' && Number(h[0].unit_price) === 100000, JSON.stringify(h));
  await call(U(1), 'delete_item_price', { id: h[0].line_id });
  assert(Math.round(Number((await get(a)).base_price) * 3) === 90000, 'xóa giá tay thì về giá phiếu');
  assert(await throws(() => call(U(1), 'save_item_prices', { lines: [{ item_id: b, unit_price: 0 }] })), 'giá 0');
  assert(await throws(() => call(U(2), 'save_item_prices', { lines: [{ item_id: b, unit_price: 1 }] })), 'chi nhánh không được nhập giá');
  const c = await mk('GV-3', null, 1);
  await call(U(1), 'save_item_prices', { lines: [{ item_id: c, unit_price: 5 }] });
  await call(U(1), 'delete_item', { id: c });   // có giá tay vẫn xóa được vật tư
});
await ok('Điều chuyển chốt giá vốn lúc gửi; chi nhánh không thấy giá; đặt quy đổi thì giá chia lại', async () => {
  const id = (await db.query("insert into items (code, name, unit) values ('DCG-1', 'Thử giá điều chuyển', 'hộp') returning id")).rows[0].id;
  await call(U(1), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 20, unit_mode: 'base' }] });
  const push = () => call(U(3), 'push_transfer', { to_branch_id: 8, lines: [{ item_id: id, qty: 4 }] });
  const get = async (u, tid) => (await call(u, 'list_transfers')).find(x => x.id === tid);
  const t0 = await push();
  assert((await get(U(1), t0.id)).lines[0].unit_cost === null, 'chưa có giá thì để trống');
  await call(U(1), 'save_item_prices', { lines: [{ item_id: id, unit_price: 50000 }] });
  const t1 = await push();
  assert(!('unit_cost' in t1.lines[0]), 'kho chi nhánh không được thấy giá');
  await call(U(1), 'save_item_prices', { lines: [{ item_id: id, unit_price: 70000 }] });
  assert(Number((await get(U(1), t1.id)).lines[0].unit_cost) === 50000, 'giá đã chốt không đổi');
  assert(!('unit_cost' in (await get(U(2), t1.id)).lines[0]), 'list_transfers lộ giá');
  assert((await call(U(2), 'report_transfers', {})).every(x => x.lines.every(l => !('unit_cost' in l))), 'báo cáo lộ giá');
  await call(U(1), 'set_item_conversion', { item_id: id, small_unit: 'cái', factor: 10 });
  const l = (await get(U(1), t1.id)).lines[0];
  assert(Number(l.unit_cost) * Number(l.qty_approved) === 200000, 'thành tiền phải giữ nguyên sau quy đổi');
  assert(Number((await call(U(1), 'list_prices', {}))[String(id)].base_price) === 7000, 'giá tay phải chia theo quy đổi');
});
await ok('Xuất dùng chốt giá vốn lúc ghi; chi nhánh không thấy giá; quy đổi giữ nguyên thành tiền', async () => {
  const id = (await db.query("insert into items (code, name, unit) values ('XDG-1', 'Thử giá xuất dùng', 'hộp') returning id")).rows[0].id;
  await call(U(1), 'record_receipt', { branch_id: 5, lines: [{ item_id: id, qty: 20, unit_mode: 'base' }] });
  const use = async () => (await call(U(3), 'record_usage', { lines: [{ item_id: id, qty: 2 }] })).id;
  const row = async (u, doc) => (await call(u, 'report_usage', {})).find(x => x.doc_id === doc);
  const d0 = await use();
  assert((await row(U(1), d0)).unit_cost === null, 'chưa có giá thì để trống');
  await call(U(1), 'save_item_prices', { lines: [{ item_id: id, unit_price: 50000 }] });
  const d1 = await use();
  await call(U(1), 'save_item_prices', { lines: [{ item_id: id, unit_price: 70000 }] });
  assert(Number((await row(U(1), d1)).unit_cost) === 50000, 'giá đã chốt không đổi');
  assert(!('unit_cost' in (await row(U(2), d1))), 'báo cáo lộ giá');
  assert((await call(U(2), 'list_usage', {})).every(d => d.lines.every(l => !('unit_cost' in l))), 'list_usage lộ giá');
  await call(U(1), 'set_item_conversion', { item_id: id, small_unit: 'cái', factor: 10 });
  const x = await row(U(1), d1);
  assert(Number(x.unit_cost) * Number(x.qty) === 100000, 'thành tiền phải giữ nguyên sau quy đổi');
});
await ok('Không có tồn âm', async () => assert(Number((await db.query('select count(*) c from stock_lots where qty<0')).rows[0].c) === 0));
await ok('Sổ kho khớp tồn từng lô', async () => {
  const bal = (await db.query(`select count(*) c from (select l.id from stock_lots l left join movements m on m.lot_id=l.id
    group by l.id, l.qty having l.qty <> coalesce(sum(m.qty_change),0)) x`)).rows[0].c;
  assert(Number(bal) === 0, bal + ' lô lệch');
});
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
