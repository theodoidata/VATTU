-- =====================================================================
-- NHẬP DANH MỤC + TỒN KHO XƯỞNG LAB (Xưởng răng) — theo bảng "KIỂM KÊ KHO LAB - 07/12/2026"
-- 1) Tạo nhóm "Xưởng LAB" (nếu chưa có)
-- 2) Vật tư chưa có trong danh mục → tạo mới trong nhóm Xưởng LAB (mã tự cấp VT-xxxx).
--    Vật tư đã có đúng tên (không phân biệt hoa thường) → dùng luôn, không tạo trùng.
-- 3) Lập 1 phiếu nhập "Tồn đầu kỳ" ở chi nhánh Xưởng răng với đúng số lượng trong bảng.
-- Chỉ chạy được 1 lần (chạy lại sẽ tự bỏ qua, không cộng tồn 2 lần).
-- 253 vật tư.
-- =====================================================================
create table if not exists app.flags (key text primary key, at timestamptz not null default now());
create temp table if not exists _lab (stt int, ma text, vat_tu text, so_luong numeric, don_vi text, ghi_chu text) on commit preserve rows;
truncate _lab;

do $$
declare
  v_branch smallint;
  v_group  int;
  v_doc    bigint;
  v_item   int;
  v_new    boolean;
  v_n      int := 0;
  r        record;
begin
  if exists (select 1 from app.flags where key = 'import_xuong_lab_20261207') then
    insert into _lab (stt, vat_tu, ghi_chu) values (0, '—', 'Đã nhập từ lần chạy trước, không làm gì thêm');
    return;
  end if;
  select id into v_branch from branches where code = 'XR';
  if v_branch is null then raise exception 'DỪNG: không tìm thấy chi nhánh Xưởng răng (mã XR).'; end if;

  select id into v_group from item_groups where lower(name) = lower('Xưởng LAB');
  if v_group is null then
    insert into item_groups (code, name, sort_order)
    values ('N' || lpad((coalesce((select max(substring(code from '^N(\d+)$')::int) from item_groups), 0) + 1)::text, 2, '0'),
            'Xưởng LAB', coalesce((select max(sort_order) from item_groups), 0) + 1)
    returning id into v_group;
  end if;

  insert into receipt_docs (branch_id, receipt_date, source, note)
  values (v_branch, app.today(), 'Tồn đầu kỳ', 'Nhập tồn kho Xưởng LAB theo bảng kiểm kê 07/12/2026')
  returning id into v_doc;

  for r in select * from (values
  ('Bột sứ E1 - 200g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ E2 - 200g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ To - 200g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ A1 - 200g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ A2 - 200g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ A3 - 200g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ E2 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ Pink- 50g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ A3 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ B1 - 50g ( bột sứ Zico - không kim )', 2, 'lọ', null),
  ('Bột sứ B2 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ C2- 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ C3 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ D2 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ D4 - 50g ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột khô NMo ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột khô T1 ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột khô TX ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột khô Dark Pink ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột khô Glaze ( bột sứ Zico - không kim )', 1, 'lọ', null),
  ('Bột sứ kim loại E1 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại E2 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại A1 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại A2 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại A3 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại TO 1 - 200g', 1, 'lọ', null),
  ('Bột sứ kim loại A1 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại A 3.5 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại B1 - 50g', 2, 'lọ', null),
  ('Bột sứ kim loại B2 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại B3 - 50g', 2, 'lọ', null),
  ('Bột sứ kim loại C1 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại C2 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại C3 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại D2 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại D3 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại D4 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại B4 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại NW 0.5 - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại Dark Pink - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại TX - 50g', 2, 'lọ', null),
  ('Bột sứ kim loại Pink - 50g', 1, 'lọ', null),
  ('Bột sứ kim loại Glaze ( bột bóng) - 50g', 1, 'lọ', null),
  ('Màu nướng sườn Concept A1', 19, 'lọ', null),
  ('Màu nướng sườn Concept A2', 16, 'lọ', null),
  ('Màu nướng sườn Concept Aqua plus', 11, 'lọ', null),
  ('Màu nướng sườn Aidite A1 - STW', 5, 'lọ', null),
  ('Màu nướng sườn Aidite A3 - STW', 21, 'lọ', null),
  ('Màu nướng sườn Aidite A1 - SHTW', 3, 'lọ', null),
  ('Màu nướng sườn Aidite A2 - SHTW', 6, 'lọ', null),
  ('Màu nướng sườn Aidite A3 - SHTW', 2, 'lọ', null),
  ('Màu nướng sườn Liguid A1', 3, 'lọ', null),
  ('Màu nướng sườn Liguid C3', 4, 'lọ', null),
  ('Màu nướng sườn Liguid B3', 3, 'lọ', null),
  ('Màu nướng sườn Liguid A4', 2, 'lọ', null),
  ('Màu nướng sườn Liguid A2', 18, 'lọ', null),
  ('Màu nướng sườn Liguid B2', 1, 'lọ', null),
  ('Màu nướng sườn Liguid B4', 8, 'lọ', null),
  ('Màu nướng sườn Liguid C4', 9, 'lọ', null),
  ('Màu nướng sườn Liguid D2', 1, 'lọ', null),
  ('Màu nướng sườn Liguid D3', 3, 'lọ', null),
  ('Màu nướng sườn Liguid D4', 3, 'lọ', null),
  ('Nước trộn đắp', 0.1, 'lọ', null),
  ('Đế nung sứ', 5, 'cái', null),
  ('Ốc OSS 4.8', 21, 'con', null),
  ('Ti nướng sứ', 170, 'cái', null),
  ('Càng', 30, 'cái', null),
  ('Màu quét sườn Opaque - POA1 - 6g', 3, 'lọ', null),
  ('Màu quét sườn Opaque - POA3 - 6g', 6, 'lọ', null),
  ('Màu quét sườn Opaque - POA2 - 6g', 4, 'lọ', null),
  ('Màu quét sườn Opaque - POB4 - 6g', 4, 'lọ', null),
  ('Carbon Brushes GS1DL', 4, 'cái', null),
  ('Máy lên càng - loại xịn', 2, 'máy', null),
  ('Máy lên càng - loại bình thường', 3, 'cái', null),
  ('Màu Zince Liner A1', 6, 'lọ', null),
  ('Màu Zince Liner A2', 3, 'lọ', null),
  ('Màu Zince Liner A3', 1, 'lọ', null),
  ('Màu Zince Liner Yipang A1', 1, 'lọ', null),
  ('GC INLTIAL Lisi Block - A1 HT 14', 1, 'hộp', null),
  ('GC INLTIAL Lisi Block - A3 HT 14', 1, 'hộp', null),
  ('Phôi cắt thanh bar - GR5 150x140x25', 3, 'phôi', null),
  ('Phôi cắt thanh bar - GR5 150x140x22', 1, 'phôi', null),
  ('Phôi cắt thanh bar - GR5 150x140x20', 1, 'phôi', null),
  ('Phôi cắt thanh bar - TC 4E1L 150x140x12', 1, 'phôi', null),
  ('Phôi cắt thanh bar - 2T - F 140x150x20', 2, 'phôi', null),
  ('Phôi cắt thanh bar - TC4 ELI 150x140x16', 1, 'phôi', null),
  ('Com đặc không vân - Model Resin Pink - 4g', 19, 'cái', null),
  ('Com đặc không vân - Model Resin Pink - 3g', 7, 'cái', null),
  ('Bon quét Opac Light Cure - 5g', 1, 'cái', null),
  ('Nước bóng quét lợi giả', 1, 'lọ', null),
  ('Dgum flow 6g', 2, 'cái', null),
  ('Opaque Resin Paste - White', 6, 'lọ', null),
  ('Opaque Resin Paste - Red', 8, 'lọ', null),
  ('202601002 - Red', 2, 'lọ', null),
  ('Effectshde Composite Resin Red- 3g', 3, 'lọ', null),
  ('Transparent Ceramic Effect Resin 3g', 1, 'lọ', null),
  ('Phôi nhựa Aidite Dental Was 301580 - 1000683793', 5, 'phôi', null),
  ('Phôi nhựa Aidite Dental Was 301580 - 1000433010', 3, 'phôi', null),
  ('Phôi nhựa Aidite Dental Was 301580 - 1000531623', 10, 'phôi', null),
  ('Nước Investment Mixing Liquid KPG - 2,8L', 5, 'chai', null),
  ('Cát xịt kim loại', 2, 'túi', null),
  ('Chất làm khuôn răng - PressVest', 17, 'túi', null),
  ('Nước nhựa cứng BasiQ 20 - 500ml', 2, 'chai', null),
  ('Nước nhựa cứng Srlf Curing - 250ml', 1, 'chai', null),
  ('Nhựa nấu Probase 500g', 1, 'túi', null),
  ('Kern 1kg', 1, 'túi', null),
  ('Mani Hot Acrylic Powden', 0.67, 'lọ', null),
  ('JT - 46 càng ép nhựa tháo lắp', 2, 'bộ', null),
  ('PeoBase Hot Monomer', 1, 'lít', null),
  ('Band chỉnh nha', 100, 'cái', null),
  ('Multi Unit Abm Screw CS - 01', 60, 'túi', '1 túi / 5 con'),
  ('Ống bắn nhựa cứng', 10, 'ống', null),
  ('Nong nhanh hàm dưới - Slim Line Expanden - 8mm', 10, 'dây', null),
  ('Ôc nong cố định hàm trên 9mm', 29, 'cái', null),
  ('Cây vặn hàm nong hàm dưới', 80, 'cái', null),
  ('Ôc nong nhanh hàm trên', 10, 'cái', null),
  ('Cây vặn hàm nong hàm trên', 17, 'cái', null),
  ('Ôc nong chậm hàm trên', 21, 'cái', null),
  ('Thép buộc - dây cung CN 0,80mm', 2, 'cuộn', null),
  ('Thép buộc - dây cung CN 0,8mm 50g', 4, 'cuộn', null),
  ('Cưa đai', 40, 'cái', null),
  ('Nướu tháo lắp', 15, 'cái', null),
  ('Que hàn chỉnh nha', 1, 'cuộn', null),
  ('Mũi kẹp giấy nhám', 1, 'cái', null),
  ('Đĩa cắt 20x 0.3', 2, 'cái', null),
  ('Mũi quả dứa L5', 5, 'cái', null),
  ('Mũi quả dứa E6', 3, 'cái', null),
  ('Mũi quả dứa G6', 5, 'cái', null),
  ('Đầu đánh bóng', 1, 'túi', '1 túi/ 100 cái'),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (438 ) A4', 3, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (HC4) A3', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 (HC5) A4', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 (HC5) A3', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (HC4 ) A3', 4, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 (HC5) A1', 7, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 ( HC4) A2', 8, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 ( HC5) A2', 5, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 ( HC4) A1', 8, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 ( HC4) A3.5', 7, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 ( HC5) A3.5', 6, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (438 ) A3.5', 3, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (438 ) A1', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (438 ) A2', 7, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 23 (438 ) A3', 12, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu T5/LB5 A1', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu T5 A2', 1, 'hộp', null),
  ('Mẫu răng nhựa tổng hợp - Màu 22 ( C5) A3', 2, 'hộp', null),
  ('Mũi Luxury - 20A', 100, 'con', null),
  ('Mũi Luxury - 30B', 100, 'con', null),
  ('Mũi Luxury - 30F', 100, 'con', null),
  ('Mũi Luxury - 30A', 100, 'con', null),
  ('Mũi Luxury - 30H', 200, 'con', null),
  ('Mũi Luxury - Y5D', 100, 'con', null),
  ('Mũi Luxury - 40F', 100, 'con', null),
  ('Mũi Ceramic Diamond Frinden ( HP) - CD214 - 3', 2, 'cái', null),
  ('Mũi Ceramic Diamond Frinden ( HP) - CD009 - 3', 7, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD012-3', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD012-1', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD221-5', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD012-5', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD202-5', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD012-4', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD231- 5', 1, 'cái', null),
  ('Mũi Rubber Diamond Pelishers - RD232- 5', 1, 'cái', null),
  ('Đi rãnh', 21, 'cái', null),
  ('Mũi HP 701', 3, 'cái', null),
  ('Mũi HP 5', 13, 'cái', null),
  ('Mũi HP 702', 5, 'cái', null),
  ('Mũi HP 700', 10, 'cái', null),
  ('Mũi HP 1', 10, 'cái', null),
  ('Mũi HP 7', 7, 'cái', null),
  ('Mũi đánh bóng răng', 10, 'cái', null),
  ('Đĩa cắt mài mini san - I 22 x 0,2 x 1.8', 2, 'hộp', '100 cái/ 1 hộp'),
  ('Đĩa cắt mài mini san - I 38 x 1.0 x 1.8', 2, 'hộp', '100 cái/ 1 hộp'),
  ('Đĩa cắt mài mini san - I 38 x 0.6 x 1.8', 2, 'hộp', '100 cái/ 1 hộp'),
  ('Nano glaze 10ml', 1, 'lọ', null),
  ('Tay mài sứ Marathon', 4, 'cái', null),
  ('Mũi Sirona MC x 5 Zirconia DC D3 x 1.0', 2, 'cái', null),
  ('Mũi Milling Bur Zirconia 0.5 D.C Loto', 1, 'cái', null),
  ('Mũi For AMW -520 Metal Ball - end D4 x 1.5', 3, 'cái', null),
  ('Mũi For AMW -520 Zirconia DC D4 x 1.0', 3, 'cái', null),
  ('Mũi For AMW -520 Zirconia DC D4 x 2.0', 6, 'cái', null),
  ('Mũi Milling Bur Zirconia 0.6 D.C Roto', 3, 'cái', null),
  ('Mũi Milling Bur M - 1.0- Roto', 2, 'cái', null),
  ('Cát xịt cắt sứ', 4, 'túi', null),
  ('Bột thạch cao siêu cứng', 4, 'túi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G BM 2.0 T02', 2, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G BM 1.5 T11', 5, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G BN 1.5 T10', 2, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G EM 1.5 T12', 1, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G Drill 1.5 To8', 1, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G BN 2.0 T09', 1, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G EM 1.0 T05', 1, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G Drill 2.2 T07', 2, 'mũi', null),
  ('Mũi Meta Endmill Burs Camdent 6T/6T mini/ 5T/5G BM 1.0 T03', 5, 'mũi', null),
  ('Cyber Core 1 components ( Cyllinder ) 4.8 H.11', 1130, 'con', null),
  ('Premilled ABM TA - OST - TSEL 4812 - M - N', 3, 'con', null),
  ('Cốc đúc', 2, 'cái', null),
  ('Analog mini Osstem TS 3.5', 3, 'con', null),
  ('Mũi khoan HP - 1/2', 10, 'mũi', null),
  ('Mũi khoan HP - 1', 10, 'mũi', null),
  ('Mũi khoan Reorden HP - 8 44.5mm', 4, 'mũi', null),
  ('Mũi khoan Reorden HP - 10 44.5mm', 5, 'mũi', null),
  ('Ceramic Pre- solder ( que hàn nung sứ )', 2, 'hộp', null),
  ('Analog A0G Osstem EL 48', 170, 'con', null),
  ('Analog A0G Osstem TS 45', 10, 'con', null),
  ('Analog GSTLA 350', 21, 'con', null),
  ('Analog TS 3.5', 5, 'con', null),
  ('Cắt Abutment mini size 14', 152, 'con', null),
  ('Cắt Abutment mini size 10', 262, 'con', null),
  ('Cắt Abutment Biotech size 14', 112, 'con', null),
  ('Cắt Abutment Biotech size 10', 44, 'con', null),
  ('Abutment Osstem C+S/ TSM 14mm', 108, 'con', null),
  ('Abutment Osstem GS/TS-R', 2, 'con', null),
  ('Abutment Osstem Mini', 1, 'con', null),
  ('Abutment Osstem GS/TS-M', 3, 'con', null),
  ('Abutment Straumann B/L MC 3.5', 9, 'con', null),
  ('Abutment Osstem - Premill 14mm', 52, 'con', null),
  ('Abutment Osstem - Premill 10mm', 17, 'con', null),
  ('Abutment Osstem T/L RN 4.8', 1, 'con', null),
  ('Abutment Osstem OS - US - M', 1, 'con', null),
  ('Abutment Osstem 10mm', 174, 'con', null),
  ('Phôi Zyttria C98002 Vita 1 Plus 14mm', 21, 'phôi', null),
  ('Phôi Zyttria C98002 WZ1mLA1A Plus 14mm', 10, 'phôi', null),
  ('Phôi Zyttria C98002 WZ1mLA1A Plus 12mm', 9, 'phôi', null),
  ('Phôi Zyttria C98002 WZ1mLA1A Plus 16mm', 3, 'phôi', null),
  ('Phôi Zyttria C98002 WZ1mLA1A Plus 25mm', 5, 'phôi', null),
  ('Phôi Zyttria C98005 WZ1mLA1A Plus 20mm', 5, 'phôi', null),
  ('Phôi Zyttria C98006 WZ1mLA1A Plus 22mm', 15, 'phôi', null),
  ('Phôi Zyttria C98001 WZ1mLA1A Plus 12mm', 33, 'phôi', null),
  ('Phôi Zyttria C98003 WZ1mLA1A Plus 16mm', 16, 'phôi', null),
  ('Phôi Zyttria C98004 WZ1mLA1A Plus 18mm', 5, 'phôi', null),
  ('Phôi Zyttria C98001 WZ1mLA3A Plus 12mm', 5, 'phôi', null),
  ('Phôi Emax ZirCaD', 5, 'phôi', null),
  ('Phôi Lava Esthetic', 1, 'phôi', null),
  ('Phôi Lava Espe Lava Plus', 1, 'phôi', null),
  ('Phôi Zirconia Orodent', 1, 'phôi', null),
  ('Phôi Arena Star HT 12mm', 14, 'phôi', null),
  ('Phôi Arena Star HT 16mm', 2, 'phôi', null),
  ('Phôi DD Nacerna Pearl 1 14mm', 1, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 16mm', 16, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 12mm', 15, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 14mm', 18, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 18mm', 2, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 20mm', 1, 'phôi', null),
  ('Phôi C98003 WZIMLAON - Plus 25mm', 2, 'phôi', null),
  ('Phôi Arena Star ST - AO 16mm', 3, 'phôi', null),
  ('Phôi Arena Star UM - OM1 16mm', 6, 'phôi', null),
  ('Phôi Arena Star UM - OM1 12mm', 1, 'phôi', null),
  ('Analog Osstem 3.5', 20, 'con', 'Nhận hàng ngày 10/12 · Phí 18K -CPN'),
  ('Analog Osstem 4.5', 180, 'con', 'Nhận hàng ngày 10/12'),
  ('Rimill core1 components size 10', 277, 'con', 'Nhận hàng ngày 11/12'),
  ('Rimill core1 components size 14', 100, 'con', 'Nhận hàng ngày 11/12')
  ) as x(name, qty, unit, note)
  loop
    v_n := v_n + 1;
    select id into v_item from items where lower(name) = lower(r.name) order by active desc, id limit 1;
    v_new := v_item is null;
    if v_new then
      insert into items (code, name, group_id, unit, note)
      values (app.next_item_code(), r.name, v_group, r.unit, r.note)
      returning id into v_item;
    else
      update items set active = true where id = v_item and not active;
    end if;
    insert into receipt_lines (doc_id, item_id, qty, input_qty, input_unit, lot_no, expiry_date)
    values (v_doc, v_item, r.qty, r.qty, (select unit from items where id = v_item), '', null);
    perform app.add_stock(v_branch, v_item, '', null, r.qty, 'receipt', app.today(), 'Nhập kho #' || v_doc, 'receipt', v_doc);
    insert into _lab select v_n, i.code, i.name, r.qty, i.unit,
      case when v_new then 'Tạo mới trong nhóm Xưởng LAB' else 'Đã có trong danh mục (nhóm ' || coalesce(g.name, '—') || ')' end
      from items i left join item_groups g on g.id = i.group_id where i.id = v_item;
  end loop;

  insert into app.flags (key) values ('import_xuong_lab_20261207');
end $$;

-- Kết quả: danh sách vật tư đã nhập. Dòng "Đã có trong danh mục" là vật tư dùng lại tên cũ.
select * from _lab order by stt;
