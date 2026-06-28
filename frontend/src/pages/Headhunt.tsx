/**
 * Headhunt.tsx — The Undercity Headhunt System
 *
 * Board 1: Public Red Board (all red headhunts)
 * Board 2: Underworld Board (friends/faction/NPC headhunts)
 * On Me:   Headhunts targeting you
 * My Hunts: Your placed headhunts
 */
import { useState, useEffect, useCallback, useRef } from "react";
import Shell from "../components/Shell";
import Icon from "../components/ui/Icon";
import { Modal } from "../components/ui/Modal";
import { Skeleton } from "../components/ui/Skeleton";
import { useAuth } from "../hooks/useAuth";
import { headhuntAPI } from "../services/headhunts";
import { friendsAPI } from "../services/friends";
import type { Headhunt, HeadhuntStats } from "../services/headhunts";
import type { Friend } from "../services/friends";
import { toast } from "../utils/toast";
import { userEvents } from "../utils/userEvents";
import "../styles/Headhunt.css";

// ─── Helpers ──────────────────────────────────────────────────

function fmt(n: string | number): string {
  return `$${Number(n).toLocaleString()}`;
}

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  if (d > 0) return `${d}d ${h}h`;
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const d = Math.floor(diff / 86400000);
  const h = Math.floor(diff / 3600000);
  if (d > 0) return `${d}d ago`;
  if (h > 0) return `${h}h ago`;
  return `${Math.floor(diff / 60000)}m ago`;
}

const COLOUR_CONFIG = {
  red: { label: "Public", dot: "#ef4444", bg: "rgba(239,68,68,0.1)" },
  green: { label: "Friend", dot: "#22c55e", bg: "rgba(34,197,94,0.1)" },
  blue: { label: "Faction", dot: "#3b82f6", bg: "rgba(59,130,246,0.1)" },
  black: { label: "NPC", dot: "#1f2937", bg: "rgba(31,41,55,0.15)" },
} as const;

type MainTab = "public" | "underworld" | "on-me" | "my-hunts" | "friends";

// ─────────────────────────────────────────────────────────────

export default function HeadhuntPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<MainTab>("public");

  // Public board
  const [publicBoard, setPublicBoard] = useState<Headhunt[]>([]);
  const [publicTotal, setPublicTotal] = useState(0);
  const [publicPage, setPublicPage] = useState(1);
  const [publicLoading, setPublicLoading] = useState(true);

  // Underworld board
  const [underworld, setUnderworld] = useState<Headhunt[]>([]);
  const [underworldLoading, setUnderworldLoading] = useState(false);

  // On me
  const [onMe, setOnMe] = useState<Headhunt[]>([]);
  const [onMeTotal, setOnMeTotal] = useState("0");
  const [onMeLoading, setOnMeLoading] = useState(false);

  // My hunts
  const [myActive, setMyActive] = useState<Headhunt[]>([]);
  const [myHistory, setMyHistory] = useState<Headhunt[]>([]);
  const [myLoading, setMyLoading] = useState(false);

  // Friends
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendsSlots, setFriendsSlots] = useState({ count: 0, max: 10 });
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [addFriendName, setAddFriendName] = useState("");
  const [addingFriend, setAddingFriend] = useState(false);

  // Place headhunt modal
  const [placeOpen, setPlaceOpen] = useState(false);
  const [placeTarget, setPlaceTarget] = useState("");
  const [placeAmount, setPlaceAmount] = useState("");
  const [placing, setPlacing] = useState(false);
  const [_placePreview, _setPlacePreview] = useState<{
    totalCost: string;
    colour: string;
  } | null>(null);

  // Reveal modal
  const [revealOpen, setRevealOpen] = useState(false);
  const [revealId, setRevealId] = useState<number | null>(null);
  const [revealCost, setRevealCost] = useState("0");
  const [revealing, setRevealing] = useState(false);

  // Stats
  const [myStats, setMyStats] = useState<HeadhuntStats | null>(null);

  // ─── Loaders ────────────────────────────────────────────────

  const loadPublic = useCallback((page = 1) => {
    setPublicLoading(true);
    headhuntAPI
      .getPublicBoard(page)
      .then((r) => {
        setPublicBoard(r.data);
        setPublicTotal(r.pagination.total);
        setPublicPage(page);
      })
      .catch(() => toast.error("Failed to load public board"))
      .finally(() => setPublicLoading(false));
  }, []);

  const loadUnderworld = useCallback(() => {
    setUnderworldLoading(true);
    headhuntAPI
      .getUnderworldBoard()
      .then((r) => setUnderworld(r.headhunts))
      .catch(() => {})
      .finally(() => setUnderworldLoading(false));
  }, []);

  const loadOnMe = useCallback(() => {
    setOnMeLoading(true);
    headhuntAPI
      .getOnMe()
      .then((r) => {
        setOnMe(r.headhunts);
        setOnMeTotal(r.totalValue);
      })
      .catch(() => {})
      .finally(() => setOnMeLoading(false));
  }, []);

  const loadMyHunts = useCallback(() => {
    setMyLoading(true);
    headhuntAPI
      .getMy()
      .then((r) => {
        setMyActive(r.active);
        setMyHistory(r.history);
      })
      .catch(() => {})
      .finally(() => setMyLoading(false));
  }, []);

  const loadFriends = useCallback(() => {
    setFriendsLoading(true);
    friendsAPI
      .getAll()
      .then((r) => {
        setFriends(r.friends);
        setFriendsSlots({ count: r.count, max: r.maxSlots });
      })
      .catch(() => {})
      .finally(() => setFriendsLoading(false));
  }, []);

  const loadStats = useCallback(() => {
    if (!user?.username) return;
    headhuntAPI
      .getStats(user.username)
      .then(setMyStats)
      .catch(() => {});
  }, [user]);

  // Load on tab change
  const publicRef = useRef(loadPublic);
  useEffect(() => {
    publicRef.current = loadPublic;
  }, [loadPublic]);

  useEffect(() => {
    queueMicrotask(() => {
      if (tab === "public") loadPublic(1);
      if (tab === "underworld") loadUnderworld();
      if (tab === "on-me") {
        loadOnMe();
        loadStats();
      }
      if (tab === "my-hunts") {
        loadMyHunts();
        loadStats();
      }
      if (tab === "friends") loadFriends();
    });
  }, [
    tab,
    loadPublic,
    loadUnderworld,
    loadOnMe,
    loadMyHunts,
    loadFriends,
    loadStats,
  ]);

  // ─── Actions ────────────────────────────────────────────────

  const handlePlace = async () => {
    const amount = parseInt(placeAmount, 10);
    if (!placeTarget.trim() || isNaN(amount) || amount < 1) return;
    setPlacing(true);
    try {
      const r = await headhuntAPI.place(placeTarget.trim(), amount);
      toast.success(r.message);
      setPlaceOpen(false);
      setPlaceTarget("");
      setPlaceAmount("");
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      if (tab === "my-hunts") loadMyHunts();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to place headhunt");
    } finally {
      setPlacing(false);
    }
  };

  const handleReveal = async () => {
    if (!revealId) return;
    setRevealing(true);
    try {
      const r = await headhuntAPI.reveal(revealId);
      if (r.succeeded && r.placerName) {
        toast.success(`🔍 Revealed! Placed by: ${r.placerName}`);
      } else {
        toast.error("The investigation was inconclusive. Try again.");
      }
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      setRevealOpen(false);
      loadOnMe();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Reveal failed");
    } finally {
      setRevealing(false);
    }
  };

  const handleAddFriend = async () => {
    if (!addFriendName.trim()) return;
    setAddingFriend(true);
    try {
      const r = await friendsAPI.add(addFriendName.trim());
      toast.success(r.message);
      setAddFriendName("");
      loadFriends();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to add friend");
    } finally {
      setAddingFriend(false);
    }
  };

  const handleRemoveFriend = async (id: number, username: string) => {
    try {
      await friendsAPI.remove(id);
      toast.success(`${username} removed from friends.`);
      loadFriends();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to remove friend");
    }
  };

  const openReveal = (h: Headhunt) => {
    const cost = Math.ceil(Number(h.total_cost) * 0.5);
    setRevealId(h.id);
    setRevealCost(cost.toString());
    setRevealOpen(true);
  };

  const publicTotalPages = Math.ceil(publicTotal / 20);

  // ─── Render ─────────────────────────────────────────────────

  return (
    <Shell>
      <div className="hh-container">
        <div className="hh-header">
          <h1 className="hh-title">
            <Icon name="target" size={26} className="icon-error" /> Headhunt
          </h1>
          <button className="hh-place-btn" onClick={() => setPlaceOpen(true)}>
            + Place Headhunt
          </button>
        </div>

        {/* Stats strip */}
        {myStats && (
          <div className="hh-stats-strip">
            <div className="hh-stat">
              <span className="hh-stat-label">Placed</span>
              <span className="hh-stat-value">{myStats.placed}</span>
            </div>
            <div className="hh-stat">
              <span className="hh-stat-label">On Me</span>
              <span className="hh-stat-value hh-stat-danger">
                {myStats.active.count}
              </span>
            </div>
            <div className="hh-stat">
              <span className="hh-stat-label">Active Value</span>
              <span className="hh-stat-value hh-stat-danger">
                {myStats.active.count > 0
                  ? fmt(myStats.active.totalValue)
                  : "—"}
              </span>
            </div>
            <div className="hh-stat">
              <span className="hh-stat-label">Claimed</span>
              <span className="hh-stat-value hh-stat-success">
                {myStats.claimed}
              </span>
            </div>
            <div className="hh-stat">
              <span className="hh-stat-label">Survived</span>
              <span className="hh-stat-value">{myStats.survived}</span>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="hh-tabs">
          {(
            [
              { key: "public", label: "🔴 Red Board" },
              { key: "underworld", label: "🌐 Underworld" },
              { key: "on-me", label: "🎯 On Me" },
              { key: "my-hunts", label: "📋 My Hunts" },
              { key: "friends", label: "👤 Friends" },
            ] as { key: MainTab; label: string }[]
          ).map((t) => (
            <button
              key={t.key}
              className={`hh-tab ${tab === t.key ? "active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              {t.label}
              {t.key === "on-me" && myStats && myStats.active.count > 0 && (
                <span className="hh-tab-badge">{myStats.active.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* ══ PUBLIC RED BOARD ══ */}
        {tab === "public" && (
          <div className="hh-panel">
            <p className="hh-panel-desc">
              All public headhunts. Hospitalize a target to claim their bounty.
            </p>
            {publicLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <>
                {publicBoard.length === 0 ? (
                  <div className="hh-empty">
                    No active headhunts on the board.
                  </div>
                ) : (
                  <div className="hh-list">
                    {publicBoard.map((h) => (
                      <HeadhuntRow key={h.id} headhunt={h} showTarget />
                    ))}
                  </div>
                )}
                {publicTotalPages > 1 && (
                  <div className="hh-pagination">
                    <button
                      className="hh-page-btn"
                      disabled={publicPage <= 1}
                      onClick={() => loadPublic(publicPage - 1)}
                    >
                      Prev
                    </button>
                    <span>
                      Page {publicPage} of {publicTotalPages}
                    </span>
                    <button
                      className="hh-page-btn"
                      disabled={publicPage >= publicTotalPages}
                      onClick={() => loadPublic(publicPage + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ══ UNDERWORLD BOARD ══ */}
        {tab === "underworld" && (
          <div className="hh-panel">
            <p className="hh-panel-desc">
              Headhunts on your friends, faction members, and NPC targets.
              Colour indicates relationship. Help protect your network.
            </p>
            {underworldLoading ? (
              <Skeleton width={300} height={4} />
            ) : underworld.length === 0 ? (
              <div className="hh-empty">
                No underworld headhunts visible. Add friends or join a gang to
                see their headhunts here.
              </div>
            ) : (
              <div className="hh-list">
                {underworld.map((h) => (
                  <HeadhuntRow key={h.id} headhunt={h} showTarget showColour />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ══ ON ME ══ */}
        {tab === "on-me" && (
          <div className="hh-panel">
            {onMeLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <>
                {onMe.length > 0 && (
                  <div className="hh-danger-banner">
                    <Icon name="warning" size={18} className="icon-error" />
                    <div>
                      <strong>
                        {onMe.length} active headhunt
                        {onMe.length !== 1 ? "s" : ""} on you
                      </strong>
                      <span> — Total value: {fmt(onMeTotal)}</span>
                    </div>
                  </div>
                )}
                {onMe.length === 0 ? (
                  <div className="hh-empty">
                    ✅ No headhunts on you. Stay safe.
                  </div>
                ) : (
                  <div className="hh-list">
                    {onMe.map((h) => (
                      <div key={h.id} className="hh-row">
                        <ColourDot colour={h.colour} />
                        <div className="hh-row-info">
                          <span className="hh-row-amount">{fmt(h.amount)}</span>
                          <span className="hh-row-placer">
                            by{" "}
                            {h.revealed
                              ? h.placer_name
                              : h.is_anonymous
                                ? "Anonymous 🕵️"
                                : h.placer_name}
                          </span>
                          <span className="hh-row-time">
                            Expires {timeLeft(h.expires_at)}
                          </span>
                        </div>
                        {h.is_anonymous && !h.revealed && (
                          <button
                            className="hh-reveal-btn"
                            onClick={() => openReveal(h)}
                          >
                            Investigate
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ══ MY HUNTS ══ */}
        {tab === "my-hunts" && (
          <div className="hh-panel">
            {myLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <>
                <div className="hh-section">
                  <h3 className="hh-section-title">
                    Active ({myActive.length}/{10})
                  </h3>
                  {myActive.length === 0 ? (
                    <div className="hh-empty">No active headhunts placed.</div>
                  ) : (
                    <div className="hh-list">
                      {myActive.map((h) => (
                        <HeadhuntRow key={h.id} headhunt={h} showTarget />
                      ))}
                    </div>
                  )}
                </div>

                {myHistory.length > 0 && (
                  <div className="hh-section">
                    <h3 className="hh-section-title">History</h3>
                    <div className="hh-list">
                      {myHistory.map((h) => (
                        <div key={h.id} className="hh-row hh-row-history">
                          <ColourDot colour={h.colour} />
                          <div className="hh-row-info">
                            <span className="hh-row-target">
                              {h.target_name}
                            </span>
                            <span className="hh-row-amount">
                              {fmt(h.amount)}
                            </span>
                            <span
                              className={`hh-row-status hh-status-${h.status}`}
                            >
                              {h.status === "claimed"
                                ? "✅ Claimed"
                                : "⏰ Expired"}
                            </span>
                            <span className="hh-row-time">
                              {timeAgo(h.expires_at)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ══ FRIENDS ══ */}
        {tab === "friends" && (
          <div className="hh-panel">
            <p className="hh-panel-desc">
              Friends affect headhunt colours. Headhunts on your friends appear
              on the Underworld Board. Default limit: 10 friends.
            </p>
            <div className="hh-friends-header">
              <span className="hh-friends-count">
                {friendsSlots.count} / {friendsSlots.max} friends
              </span>
              <div className="hh-add-friend-form">
                <input
                  className="hh-input"
                  placeholder="Username to add..."
                  value={addFriendName}
                  onChange={(e) => setAddFriendName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleAddFriend();
                  }}
                />
                <button
                  className="hh-add-btn"
                  disabled={addingFriend || !addFriendName.trim()}
                  onClick={() => void handleAddFriend()}
                >
                  {addingFriend ? "Adding..." : "Add"}
                </button>
              </div>
            </div>

            {friendsLoading ? (
              <Skeleton width={300} height={4} />
            ) : friends.length === 0 ? (
              <div className="hh-empty">
                No friends yet. Add some to see their headhunts.
              </div>
            ) : (
              <div className="hh-friends-list">
                {friends.map((f) => (
                  <div key={f.id} className="hh-friend-row">
                    <div className="hh-friend-info">
                      <span className="hh-friend-name">{f.username}</span>
                      <span className="hh-friend-level">Level {f.level}</span>
                    </div>
                    <button
                      className="hh-remove-btn"
                      onClick={() =>
                        void handleRemoveFriend(f.friend_id, f.username)
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── PLACE HEADHUNT MODAL ── */}
      <Modal
        isOpen={placeOpen}
        onClose={() => {
          if (!placing) setPlaceOpen(false);
        }}
        title="🎯 Place Headhunt"
        titleId="place-hh"
      >
        <div className="hh-modal-form">
          <p className="hh-modal-desc">
            Headhunt expires in 7 days. <strong>No refunds.</strong>
            Friends get green colour (+25% anon fee). Faction members get blue
            (+25% anon fee). Strangers get red (public).
          </p>
          <div className="hh-form-field">
            <label className="hh-label">Target Username</label>
            <input
              className="hh-input"
              placeholder="Who do you want hunted?"
              value={placeTarget}
              onChange={(e) => setPlaceTarget(e.target.value)}
            />
          </div>
          <div className="hh-form-field">
            <label className="hh-label">Amount ($1 minimum)</label>
            <input
              className="hh-input"
              type="number"
              min={1}
              placeholder="1000000"
              value={placeAmount}
              onChange={(e) => setPlaceAmount(e.target.value)}
            />
          </div>
          {parseInt(placeAmount) > 0 && (
            <div className="hh-cost-preview">
              <span>
                Amount: <strong>{fmt(parseInt(placeAmount) || 0)}</strong>
              </span>
              <span>
                Anon fee (if friend/faction):{" "}
                <strong>
                  +{fmt(Math.ceil((parseInt(placeAmount) || 0) * 0.25))}
                </strong>
              </span>
              <span className="hh-cost-note">
                Colour determined automatically based on relationship.
              </span>
            </div>
          )}
          <div className="hh-modal-actions">
            <button
              className="hh-place-confirm-btn"
              disabled={placing || !placeTarget.trim() || !placeAmount}
              onClick={() => void handlePlace()}
            >
              {placing ? "Placing..." : "Place Headhunt 🎯"}
            </button>
            <button
              className="hh-cancel-btn"
              disabled={placing}
              onClick={() => setPlaceOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── REVEAL MODAL ── */}
      <Modal
        isOpen={revealOpen}
        onClose={() => {
          if (!revealing) setRevealOpen(false);
        }}
        title="🔍 Church Investigation"
        titleId="reveal-hh"
      >
        <div className="hh-modal-form">
          <p className="hh-modal-desc">
            Pay the Church to investigate who placed this headhunt on you.
            <strong> 25% chance</strong> of successful identification. Cost:{" "}
            <strong>{fmt(revealCost)}</strong> (50% of headhunt's total cost).
          </p>
          <div className="hh-modal-actions">
            <button
              className="hh-place-confirm-btn"
              disabled={revealing}
              onClick={() => void handleReveal()}
            >
              {revealing
                ? "Investigating..."
                : `Investigate (${fmt(revealCost)})`}
            </button>
            <button
              className="hh-cancel-btn"
              disabled={revealing}
              onClick={() => setRevealOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </Shell>
  );
}

// ─── Sub-components ───────────────────────────────────────────

function ColourDot({ colour }: { colour: string }) {
  const cfg =
    COLOUR_CONFIG[colour as keyof typeof COLOUR_CONFIG] ?? COLOUR_CONFIG.red;
  return (
    <div
      className="hh-colour-dot"
      style={{ background: cfg.dot }}
      title={cfg.label}
    />
  );
}

function HeadhuntRow({
  headhunt: h,
  showTarget,
  showColour,
}: {
  headhunt: Headhunt;
  showTarget?: boolean;
  showColour?: boolean;
}) {
  const cfg = COLOUR_CONFIG[h.colour] ?? COLOUR_CONFIG.red;
  return (
    <div className="hh-row" style={{ borderLeftColor: cfg.dot }}>
      <ColourDot colour={h.colour} />
      <div className="hh-row-info">
        <span className="hh-row-amount">{fmt(h.amount)}</span>
        {showTarget && (
          <span className="hh-row-target">
            Target: <strong>{h.target_name}</strong>
            {h.target_level && ` (Lv ${h.target_level})`}
          </span>
        )}
        <span className="hh-row-placer">
          by {h.is_npc ? (h.npc_name ?? "NPC") : h.placer_name}
        </span>
        {showColour && (
          <span className="hh-colour-badge" style={{ color: cfg.dot }}>
            {cfg.label}
          </span>
        )}
        <span className="hh-row-time">Expires {timeLeft(h.expires_at)}</span>
      </div>
    </div>
  );
}

// COLOUR_CONFIG defined at top of file
