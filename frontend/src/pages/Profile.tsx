import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import Shell from "../components/Shell";
import Icon from "../components/ui/Icon";
import { Skeleton } from "../components/ui/Skeleton";
import { profileAPI } from "../services/profile";
import type { ProfileResponse } from "../services/profile";
import { toast } from "../utils/toast";
import "../styles/Profile.css";

// ─── Helpers ─────────────────────────────────────────────────

function fmt(n: string | number): string {
  return `$${Number(n).toLocaleString()}`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const d = Math.floor(diff / 86400000);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor(diff / 60000);
  if (d > 0) return `${d}d ago`;
  if (h > 0) return `${h}h ago`;
  if (m > 0) return `${m}m ago`;
  return "just now";
}

function successRate(attempts: number, successes: number): string {
  if (attempts === 0) return "0%";
  return `${Math.round((successes / attempts) * 100)}%`;
}

const RING_EMOJIS: Record<string, string> = {
  plastic: "⚪",
  silver: "🪙",
  gold: "🥇",
  diamond: "💎",
  platinum: "⬜",
  ruby: "❤️",
};

// ─────────────────────────────────────────────────────────────

export default function Profile() {
  const { username } = useParams<{ username: string }>();
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRef = useRef<() => void>(() => {});
  const load = useCallback(() => {
    if (!username) return;
    setError(null);
    setLoading(true);
    profileAPI
      .get(username)
      .then(setData)
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Failed to load profile";
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [username]);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  useEffect(() => {
    loadRef.current();
  }, [username]);

  // ─── Loading ──────────────────────────────────────────────

  if (loading) {
    return (
      <Shell>
        <div className="profile-container">
          <div className="profile-header">
            <h1 className="profile-title">
              <Icon name="profile" size={28} className="icon-accent" /> Profile
            </h1>
          </div>
          <Skeleton width={300} height={4} />
        </div>
      </Shell>
    );
  }

  if (error || !data) {
    return (
      <Shell>
        <div className="profile-error" role="alert">
          <p>{error ?? "Player not found"}</p>
          <button className="profile-retry-btn" onClick={load}>
            Retry
          </button>
        </div>
      </Shell>
    );
  }

  const { user, crimeStats, topCrime, marriage, pvpStats } = data;

  const blessingActive =
    marriage?.blessing_expires_at &&
    new Date(marriage.blessing_expires_at) > new Date();

  // ─── Render ───────────────────────────────────────────────

  return (
    <Shell>
      <div className="profile-container">
        {/* ── RIP Memorial Banner ── */}
        {(user as unknown as { is_memorial: boolean }).is_memorial && (
          <div className="profile-memorial-banner">
            <span className="profile-memorial-icon">🕊️</span>
            <div>
              <div className="profile-memorial-title">
                In Loving Memory of {user.username}
              </div>
              {(user as unknown as { memorial_message: string | null })
                .memorial_message && (
                <div className="profile-memorial-msg">
                  {
                    (user as unknown as { memorial_message: string })
                      .memorial_message
                  }
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Player Card ── */}
        <div className="profile-card">
          <div className="profile-avatar">
            <Icon name="player" size={48} className="icon-accent" />
          </div>
          <div className="profile-info">
            <h1 className="profile-username">{user.username}</h1>
            <span className="profile-level">Level {user.level}</span>
            <div className="profile-meta">
              <span className="profile-joined">
                Joined {fmtDate(user.created_at)}
              </span>
              {user.last_seen_at && (
                <span className="profile-seen">
                  Last seen {timeAgo(user.last_seen_at)}
                </span>
              )}
              {(user as unknown as { current_city: string }).current_city &&
                (user as unknown as { current_city: string }).current_city !==
                  "undercity" && (
                  <span className="profile-location">
                    ✈️ Currently in{" "}
                    {(user as unknown as { current_city: string }).current_city}
                  </span>
                )}
            </div>
          </div>
        </div>

        {/* ── Marriage Card ── */}
        {marriage && (
          <div className="profile-marriage-card">
            <div className="profile-marriage-header">
              <span className="profile-marriage-ring">
                {RING_EMOJIS[marriage.ring_slug] ?? "💍"}
              </span>
              <div className="profile-marriage-info">
                <div className="profile-marriage-title">
                  {marriage.marriage_status === "widowed" ? (
                    "💔 Widowed"
                  ) : (
                    <>
                      Married to{" "}
                      <Link
                        to={`/profile/${marriage.spouse_name}`}
                        className="profile-spouse-link"
                      >
                        {marriage.spouse_name}
                      </Link>
                    </>
                  )}
                </div>
                <div className="profile-marriage-sub">
                  {marriage.ring_name} · Wedding gift:{" "}
                  {fmt(marriage.wedding_donation)} ·{" "}
                  {marriage.days_together ?? 0} days together
                </div>
                <div className="profile-marriage-date">
                  Since {fmtDate(marriage.wedding_date)}
                  {marriage.is_church_day_wedding && " ✨ Church Day"}
                  {marriage.honeymoon_completed && " 🌺 Hawaii"}
                </div>
              </div>
              {blessingActive && (
                <div className="profile-blessing-badge">Sacred Union ✨</div>
              )}
            </div>
          </div>
        )}

        {/* ── Stats Grid ── */}
        <div className="profile-stats-grid">
          <div className="profile-stat-card">
            <Icon name="money" size={20} className="icon-accent" />
            <span className="profile-stat-label">Cash</span>
            <span className="profile-stat-value">{fmt(user.money)}</span>
          </div>
          <div className="profile-stat-card">
            <Icon name="credits" size={20} className="icon-accent" />
            <span className="profile-stat-label">Honor</span>
            <span className="profile-stat-value">
              {(user.credits as number).toLocaleString()}
            </span>
          </div>
          <div className="profile-stat-card">
            <Icon name="nerve" size={20} className="icon-accent" />
            <span className="profile-stat-label">Nerve</span>
            <span className="profile-stat-value">
              {user.nerve}/{user.max_nerve}
            </span>
          </div>
          <div className="profile-stat-card">
            <Icon name="life" size={20} className="icon-error" />
            <span className="profile-stat-label">Life</span>
            <span className="profile-stat-value">
              {user.life}/{user.max_life}
            </span>
          </div>
        </div>

        {/* ── Two Column Layout ── */}
        <div className="profile-columns">
          {/* Crime Stats */}
          <div className="profile-section">
            <h2 className="profile-section-title">
              <Icon name="crime" size={16} className="icon-accent" /> Crime
              Record
            </h2>
            <div className="profile-stat-rows">
              <div className="profile-stat-row">
                <span>Total Attempts</span>
                <span>{crimeStats.total_attempts.toLocaleString()}</span>
              </div>
              <div className="profile-stat-row">
                <span>Successes</span>
                <span className="profile-success">
                  {crimeStats.total_successes.toLocaleString()}
                </span>
              </div>
              <div className="profile-stat-row">
                <span>Failures</span>
                <span className="profile-fail">
                  {crimeStats.total_failures.toLocaleString()}
                </span>
              </div>
              <div className="profile-stat-row">
                <span>Success Rate</span>
                <span>
                  {successRate(
                    crimeStats.total_attempts,
                    crimeStats.total_successes,
                  )}
                </span>
              </div>
              {topCrime && (
                <div className="profile-stat-row">
                  <span>Favourite Crime</span>
                  <span className="profile-top-crime">
                    {topCrime.name} ({topCrime.attempts}x)
                  </span>
                </div>
              )}
              {user.last_crime_at && (
                <div className="profile-stat-row">
                  <span>Last Crime</span>
                  <span>{timeAgo(user.last_crime_at)}</span>
                </div>
              )}
            </div>
          </div>

          {/* PvP Stats */}
          {pvpStats && (
            <div className="profile-section">
              <h2 className="profile-section-title">
                <Icon name="attack" size={16} className="icon-error" /> Combat
                Record
              </h2>
              <div className="profile-stat-rows">
                <div className="profile-stat-row">
                  <span>Attacks Launched</span>
                  <span>{pvpStats.total_attacks.toLocaleString()}</span>
                </div>
                <div className="profile-stat-row">
                  <span>Players Mugged</span>
                  <span className="profile-success">
                    {pvpStats.total_mugged.toLocaleString()}
                  </span>
                </div>
                <div className="profile-stat-row">
                  <span>Hospitalized</span>
                  <span className="profile-fail">
                    {pvpStats.total_hospitalized.toLocaleString()}
                  </span>
                </div>
                <div className="profile-stat-row">
                  <span>Total Stolen</span>
                  <span className="profile-success">
                    {fmt(pvpStats.total_stolen)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}
