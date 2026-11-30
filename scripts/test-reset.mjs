// Kiểm thử: reset_data.sql (về 0, giữ danh mục) + chạy lại setup không nạp lại tồn Excel + fix_remove_excel_opening.sql
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const db = new PGlite();
const base = ['../src/demo/shim.sql', '../supabase/sql/01_schema.sql', '../supabase/sql/02_functions.sql', '../supabase/sql/03_seed.sql'];
for (const f of base) await db.exec(read(f));
await db.exec(read('../supabase/sql/05_import_excel.sql'));
const n = async t => Number((await db.query(`select count(*) c from ${t}`)).rows[0].c);
const sumLots = async () => Number((await db.query('select coalesce(sum(qty),0) s from stock_lots')).rows[0].s);
const fail = m => { console.error('SAI:', m); process.exit(1); };
const items = await n('items'), groups = await n('item_groups');
if (await n('stock_lots') === 0) fail('lần đầu phải có tồn đầu kỳ');
// 1) Đưa về 0
await db.exec(read('../supabase/reset_data.sql'));
if (await sumLots() !== 0 || await n('items') !== items || await n('item_groups') !== groups) fail('reset sai');
// 2) Chạy lại phần 05 (như chạy lại setup.sql) → KHÔNG được nạp lại tồn
await db.exec(read('../supabase/sql/05_import_excel.sql'));
if (await sumLots() !== 0) fail('chạy lại setup đã nạp lại tồn Excel');
// 3) Giả lập lỗi cũ: tồn Excel bị nạp lại + 1 phiếu nhập thật, rồi chạy file gỡ
const it = (await db.query('select id from items order by id limit 2')).rows.map(r => r.id);
await db.exec(`select app.add_stock(1::smallint, ${it[0]}, null, null, 10, 'adjust', app.today(), 'Tồn đầu kỳ từ file Excel', null, null);
               select app.add_stock(2::smallint, ${it[1]}, null, null, 5, 'adjust', app.today(), 'Tồn đầu kỳ từ file Excel', null, null);
               select app.add_stock(1::smallint, ${it[0]}, null, null, 3, 'receipt', app.today(), 'Phiếu nhập thật', null, null);
               delete from app.flags where key = 'excel_opening_removed';`);
await db.exec(read('../supabase/fix_remove_excel_opening.sql'));
const left = Number((await db.query(`select coalesce(sum(qty),0) s from stock_lots where item_id=${it[0]} and branch_id=1`)).rows[0].s);
const left2 = Number((await db.query(`select coalesce(sum(qty),0) s from stock_lots where item_id=${it[1]} and branch_id=2`)).rows[0].s);
if (left !== 3 || left2 !== 0) fail(`gỡ sai: còn ${left} / ${left2} (phải 3 / 0)`);
await db.exec(read('../supabase/fix_remove_excel_opening.sql')); // chạy lần 2 không làm gì
if (Number((await db.query(`select coalesce(sum(qty),0) s from stock_lots where item_id=${it[0]} and branch_id=1`)).rows[0].s) !== 3) fail('chạy lần 2 bị trừ thêm');
console.log('reset + chạy lại setup + gỡ tồn Excel: đạt');
