import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useIsMobile } from './ui';

type More = readonly [string, ReactNode] | false | null | undefined | '';
/** Một dòng trên điện thoại: tên + dòng phụ nhỏ | số chính. `more`: chi tiết, bấm vào mới hiện. `action`: ô nhập / nút, nằm ngoài vùng bấm */
export type MRow = { key: string | number; title: ReactNode; sub?: ReactNode; right?: ReactNode; rightSub?: ReactNode; more?: More[]; action?: ReactNode; onClick?: () => void; dim?: boolean; on?: boolean };

/** Máy tính: hiện bảng (children). Điện thoại: hiện danh sách gọn, chữ giải nghĩa cột chỉ ghi 1 lần ở đầu */
export function ListSm({ head, rows, children }: { head?: readonly [string, string]; rows: MRow[]; children?: ReactNode }) {
  const isMobile = useIsMobile();
  if (!isMobile) return <>{children}</>;
  return (
    <div className="mlist">
      {head && <div className="mlist-head"><span>{head[0]}</span><span>{head[1]}</span></div>}
      {rows.map(({ key, ...r }) => <Row key={key} {...r} />)}
    </div>
  );
}

function Row({ title, sub, right, rightSub, more, action, onClick, dim, on }: Omit<MRow, 'key'>) {
  const [open, setOpen] = useState(false);
  const extra = (more ?? []).filter((m): m is readonly [string, ReactNode] => Array.isArray(m) && m[1] != null && m[1] !== '');
  const body = <>
    <span className="mrow-l"><span className="mrow-t">{title}</span>{sub && <span className="mrow-s">{sub}</span>}</span>
    {right != null && <span className="mrow-r"><b>{right}</b>{rightSub && <span className="mrow-s">{rightSub}</span>}</span>}
  </>;
  return (
    <div className={`mrow${on ? ' on' : ''}`} style={dim ? { opacity: .55 } : undefined}>
      <div className="mrow-line">
        {onClick ? <button type="button" className="mrow-main" onClick={onClick}>{body}</button>
          : extra.length ? <button type="button" className="mrow-main" aria-expanded={open} onClick={() => setOpen(o => !o)}>{body}<ChevronDown size={15} className={`mrow-chev${open ? ' up' : ''}`} /></button>
          : <div className="mrow-main">{body}</div>}
        {action && <div className="mrow-act">{action}</div>}
      </div>
      {open && !onClick && extra.length > 0 && <dl className="mrow-more">{extra.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </div>
  );
}
