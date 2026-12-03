import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search, SearchX, X, type LucideIcon } from 'lucide-react';

interface Destination {
  to: string;
  label: string;
  description: string;
  icon: LucideIcon;
}
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

export function WorkspaceSearch({ items }: { items: Destination[] }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const id = useId();
  const results = useMemo(
    () =>
      items.filter((item) =>
        normalize(item.label + ' ' + item.description).includes(normalize(query.trim())),
      ),
    [items, query],
  );
  const selected = Math.min(active, Math.max(0, results.length - 1));
  const close = () => setOpen(false);
  const go = (to: string) => {
    close();
    navigate(to);
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || event.isComposing)
        return;
      if (document.querySelector('[role="dialog"], dialog[open]') && !dialog.current?.open) return;
      event.preventDefault();
      setOpen((current) => !current);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    if (!open) {
      dialog.current?.close();
      return;
    }
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setActive(0);
    dialog.current?.showModal();
    input.current?.focus();
    return () => {
      dialog.current?.close();
      returnFocus.current?.focus();
    };
  }, [open]);
  useEffect(() => {
    if (open)
      document.getElementById(id + '-option-' + selected)?.scrollIntoView({ block: 'nearest' });
  }, [id, selected, open]);
  return (
    <>
      <button
        type="button"
        className="workspace-search-trigger"
        aria-label="Tìm chức năng"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={() => setOpen(true)}
      >
        <Search size={17} />
        <span>Tìm nhanh</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="workspace-command"
        aria-labelledby={id + '-title'}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), a[href], [tabindex="0"]',
            ),
          ).filter((node) => node.getClientRects().length > 0);
          const first = controls[0],
            last = controls[controls.length - 1];
          if (!first) {
            event.preventDefault();
            return;
          }
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const box = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < box.left ||
              event.clientX > box.right ||
              event.clientY < box.top ||
              event.clientY > box.bottom
            )
              close();
          }
        }}
      >
        <div className="command-header">
          <span className="command-symbol">
            <Search size={20} />
          </span>
          <div>
            <h2 id={id + '-title'}>Bạn muốn làm gì?</h2>
            <p>Tìm và mở chức năng trong không gian của bạn.</p>
          </div>
          <button type="button" onClick={close} aria-label="Đóng tìm kiếm">
            <X size={19} />
          </button>
        </div>
        <div className="command-input-wrap">
          <Search size={19} aria-hidden="true" />
          <input
            ref={input}
            value={query}
            placeholder="Tìm lịch học, bài tập, lộ trình…"
            role="combobox"
            aria-label="Tìm chức năng trong hệ thống"
            aria-expanded="true"
            aria-controls={id + '-results'}
            aria-autocomplete="list"
            aria-activedescendant={results.length ? id + '-option-' + selected : undefined}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setActive(
                  (selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) %
                    Math.max(1, results.length),
                );
              }
              if (event.key === 'Enter' && results[selected]) {
                event.preventDefault();
                go(results[selected].to);
              }
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Xóa tìm kiếm"
              onClick={() => {
                setQuery('');
                setActive(0);
                input.current?.focus();
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <p className="command-result-count" aria-live="polite">
          {query ? `${results.length} chức năng phù hợp` : 'Chức năng của bạn'}
        </p>
        <div
          id={id + '-results'}
          role="listbox"
          aria-label="Kết quả tìm chức năng"
          className="command-results"
        >
          {results.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.to}
                id={id + '-option-' + index}
                type="button"
                role="option"
                aria-selected={selected === index}
                tabIndex={-1}
                onPointerMove={() => setActive(index)}
                onClick={() => go(item.to)}
              >
                <span className="command-item-icon">
                  <Icon size={20} strokeWidth={1.7} />
                </span>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.description}</small>
                </span>
                <CornerDownLeft size={17} className="command-enter" aria-hidden="true" />
              </button>
            );
          })}
        </div>
        {!results.length && (
          <div className="command-no-results">
            <SearchX size={30} />
            <strong>Chưa tìm thấy chức năng</strong>
            <p>Thử một từ khác như “lịch” hoặc “hồ sơ”.</p>
          </div>
        )}
        <div className="command-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> Chọn
          </span>
          <span>
            <kbd>Enter</kbd> Mở
          </span>
          <span>
            <kbd>Esc</kbd> Đóng
          </span>
        </div>
      </dialog>
    </>
  );
}
