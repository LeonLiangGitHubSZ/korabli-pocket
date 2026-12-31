// 从底部弹出的面板（选船、详情）
import { useEffect, type ReactNode } from "react";

interface Props {
  title: ReactNode;
  onClose: () => void;
  head?: ReactNode;
  children: ReactNode;
  closeText?: string;
}

export function Sheet({ title, onClose, head, children, closeText = "关闭" }: Props) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel" role="dialog" aria-modal="true">
        <div className="head">
          <div className="head-row">
            <div className="head-title">{title}</div>
            <button className="ghost" onClick={onClose}>{closeText}</button>
          </div>
          {head}
        </div>
        <div className="body">{children}</div>
      </div>
    </div>
  );
}
