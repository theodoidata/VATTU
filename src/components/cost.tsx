// Giá trị tiền của phiếu điều chuyển (chỉ người có quyền inv_price_view)
import { useMemo } from 'react';
import { useApp } from '../lib/app-context';
import { fmtMoney, hasPack } from '../lib/format';
import type { Transfer, TransferLine } from '../lib/types';
import { usePrices, useUnitMap } from './ui';

/** price: giá 1 đơn vị mua đã kèm đơn vị, vd "350.000 đ/hộp" ('' = chưa có giá) */
export type LineCost = { qty: number; amount: number | null; price: string; est: boolean };
export type CostSum = { total: number; missing: number; est: boolean };
export type TransferCost = CostSum & { received: number | null; short: boolean; byLine: Map<number, LineCost & { received: number | null }> };

export function useCosts() {
  const { has } = useApp();
  const canPrice = has('inv_price_view');
  const prices = usePrices();
  const units = useUnitMap();
  return useMemo(() => {
    /** Thành tiền 1 dòng; fixed = giá đã chốt lúc gửi (theo đơn vị dùng), không có thì tạm tính theo giá hiện tại */
    const line = (itemId: number | null, qty: number, fixed?: number | string | null, unit = ''): LineCost => {
      const raw = fixed ?? (itemId ? prices?.[itemId]?.base_price : undefined);
      const base = raw == null ? null : Number(raw);
      const u = itemId ? units.get(itemId) : undefined;
      const pack = hasPack(u);
      return { qty, est: fixed == null, amount: base == null ? null : Math.round(base * qty),
        price: base == null ? '' : `${fmtMoney(Math.round(base * (pack ? Number(u.purchase_factor) : 1)))}/${pack ? u.purchase_unit : u?.unit ?? unit}` };
    };
    const sum = (ls: LineCost[]): CostSum => {
      const used = ls.filter(l => l.qty > 0);
      return { total: used.reduce((a, l) => a + (l.amount ?? 0), 0), missing: used.filter(l => l.amount == null).length, est: used.some(l => l.amount != null && l.est) };
    };
    /** Cả phiếu. qtyOf: số đang sửa trên màn hình duyệt */
    const transfer = (t: Transfer, qtyOf?: (l: TransferLine) => number): TransferCost | null => {
      if (!canPrice || t.status === 'rejected' || t.status === 'cancelled') return null;
      const byLine: TransferCost['byLine'] = new Map();
      for (const l of t.lines) {
        const c = line(l.item_id, qtyOf ? qtyOf(l) : Number(l.qty_approved ?? l.qty_requested), l.unit_cost, l.unit);
        const got = t.status === 'received' ? Number(l.qty_received ?? l.qty_approved ?? 0) : null;
        byLine.set(l.id, { ...c, received: got == null || c.amount == null ? null : line(l.item_id, got, l.unit_cost, l.unit).amount });
      }
      const ls = [...byLine.values()];
      return { ...sum(ls), byLine, short: t.has_shortage, received: t.status === 'received' ? ls.reduce((a, l) => a + (l.received ?? 0), 0) : null };
    };
    return { canPrice, ready: prices !== null, line, sum, transfer };
  }, [canPrice, prices, units]);
}

/** Chữ ghi kèm tổng tiền: tạm tính / còn vật tư chưa có giá */
export const costNote = (c: CostSum) => [c.est && 'tạm tính', c.missing > 0 && `còn ${c.missing} vật tư chưa có giá`].filter(Boolean).join(' · ');

/** "Tổng giá trị: 1.200.000 đ (tạm tính · còn 2 vật tư chưa có giá)" */
export function CostTotal({ c, label = 'Tổng giá trị' }: { c: CostSum; label?: string }) {
  const note = costNote(c);
  return <span>{label}: <b>{fmtMoney(c.total)}</b>{note && <span className={c.missing ? 'text-warning' : 'muted'}> ({note})</span>}</span>;
}

/** Ô thành tiền trong bảng: số tiền, dưới là đơn giá */
export function CostCell({ c }: { c: LineCost | undefined }) {
  if (!c || !c.qty) return <span className="muted">—</span>;
  if (c.amount == null) return <span className="text-warning small">Chưa có giá</span>;
  return <><b>{fmtMoney(c.amount)}</b><div className="item-code">{c.price}</div></>;
}
