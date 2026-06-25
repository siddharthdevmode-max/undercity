/**
 * Notifications.tsx — In-app notification inbox
 */
import { useState, useEffect, useCallback, useRef } from "react";
import Shell from "../components/Shell";
import Icon from "../components/ui/Icon";
import { Skeleton } from "../components/ui/Skeleton";
import { notificationsAPI } from "../services/notifications";
import type { AppNotification } from "../services/notifications";
import { toast } from "../utils/toast";
import { useNavigate } from "react-router-dom";

// ─── Type config ──────────────────────────────────────────────

const TYPE_CONFIG: Record<string, { icon: string; color: string; label: string }> = {
  proposal_received:  { icon: "ring",       color: "#f59e0b", label: "Proposal"      },
  proposal_accepted:  { icon: "check",      color: "#22c55e", label: "Accepted"      },
  proposal_rejected:  { icon: "close",      color: "#ef4444", label: "Rejected"      },
  proposal_delayed:   { icon: "timer",      color: "#f59e0b", label: "Delayed"       },
  ceremony_completed: { icon: "church",     color: "#a78bfa", label: "Married"       },
  blessing_renewed:   { icon: "star",       color: "#f59e0b", label: "Blessing"      },
  blessing_expiring:  { icon: "warning",    color: "#f59e0b", label: "Expiring"      },
  blessing_expired:   { icon: "warning",    color: "#ef4444", label: "Expired"       },
  vault_matured:      { icon: "bank",       color: "#22c55e", label: "Vault Ready"   },
  overseas_matured:   { icon: "travel",     color: "#22c55e", label: "Overseas Ready"},
  charity_triggered:  { icon: "community",  color: "#f59e0b", label: "Community"     },
  attacked:           { icon: "attack",     color: "#ef4444", label: "Attack"        },
  divorced:           { icon: "close",      color: "#ef4444", label: "Divorce"       },
  tithe_failed:       { icon: "warning",    color: "#ef4444", label: "Tithe Failed"  },
  tithe_deducted:     { icon: "church",     color: "#22c55e", label: "Tithe"         },
  system:             { icon: "info",       color: "#60a5fa", label: "System"        },
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m    = Math.floor(diff / 60000);
  const h    = Math.floor(diff / 3600000);
  const d    = Math.floor(diff / 86400000);
  if (d > 0)  return `${d}d ago`;
  if (h > 0)  return `${h}h ago`;
  if (m > 0)  return `${m}m ago`;
  return "just now";
}

// ─────────────────────────────────────────────────────────────

export default function Notifications() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [total, setTotal]     = useState(0);
  const [unread, setUnread]   = useState(0);
  const [page, setPage]       = useState(1);
  const [loading, setLoading] = useState(true);

  const loadRef = useRef<(p: number) => void>(() => {});
  const load    = useCallback((p = 1) => {
    setLoading(true);
    notificationsAPI.getAll(p)
      .then((r) => {
        setNotifications(r.data);
        setTotal(r.pagination.total);
        setUnread(r.unread);
        setPage(p);
      })
      .catch(() => toast.error("Failed to load notifications"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => { loadRef.current(1); }, []);

  const handleMarkAllRead = async () => {
    await notificationsAPI.markAllRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: new Date().toISOString() })));
    setUnread(0);
    toast.success("All notifications marked as read");
  };

  const handleMarkRead = async (id: number) => {
    await notificationsAPI.markRead(id);
    setNotifications((prev) =>
      prev.map((n) => n.id === id ? { ...n, read_at: new Date().toISOString() } : n)
    );
    setUnread((prev) => Math.max(0, prev - 1));
  };

  const handleDelete = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    await notificationsAPI.delete(id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    setTotal((prev) => prev - 1);
  };

  const handleClick = async (n: AppNotification) => {
    if (!n.read_at) await handleMarkRead(n.id);
    if (n.link) navigate(n.link);
  };

  const totalPages = Math.ceil(total / 30);

  return (
    <Shell>
      <div className="notif-container">

        <div className="notif-header">
          <div>
            <h1 className="notif-title">
              <Icon name="bell" size={24} className="icon-accent" /> Notifications
            </h1>
            {unread > 0 && (
              <span className="notif-unread-count">{unread} unread</span>
            )}
          </div>
          {unread > 0 && (
            <button className="notif-mark-all-btn" onClick={() => void handleMarkAllRead()}>
              Mark all read
            </button>
          )}
        </div>

        {loading ? (
          <Skeleton width={300} height={4} />
        ) : notifications.length === 0 ? (
          <div className="notif-empty">
            <Icon name="bell" size={48} className="icon-muted" />
            <p>No notifications yet.</p>
            <p className="notif-empty-sub">
              Actions like attacks, marriage proposals, and vault maturities will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="notif-list">
              {notifications.map((n) => {
                const cfg = TYPE_CONFIG[n.type] ?? TYPE_CONFIG["system"]!;
                const isUnread = !n.read_at;

                return (
                  <div
                    key={n.id}
                    className={`notif-row ${isUnread ? "notif-unread" : ""} ${n.link ? "notif-clickable" : ""}`}
                    onClick={() => void handleClick(n)}
                  >
                    <div
                      className="notif-icon"
                      style={{ color: cfg.color, borderColor: `${cfg.color}33` }}
                    >
                      <Icon name={cfg.icon} size={18} />
                    </div>
                    <div className="notif-content">
                      <div className="notif-top">
                        <span className="notif-type-label" style={{ color: cfg.color }}>
                          {cfg.label}
                        </span>
                        <span className="notif-time">{timeAgo(n.created_at)}</span>
                        {isUnread && <span className="notif-dot" />}
                      </div>
                      <div className="notif-title-text">{n.title}</div>
                      <div className="notif-message">{n.message}</div>
                    </div>
                    <button
                      className="notif-delete-btn"
                      onClick={(e) => void handleDelete(n.id, e)}
                      aria-label="Delete notification"
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="notif-pagination">
                <button
                  className="notif-page-btn"
                  disabled={page <= 1}
                  onClick={() => loadRef.current(page - 1)}
                >
                  Prev
                </button>
                <span>Page {page} of {totalPages}</span>
                <button
                  className="notif-page-btn"
                  disabled={page >= totalPages}
                  onClick={() => loadRef.current(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}
