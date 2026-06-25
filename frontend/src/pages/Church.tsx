/**
 * Church.tsx — The Undercity Church
 *
 * Features:
 *   Confession     → trust score boost (24h cooldown)
 *   Attack Reveal  → pay to find anonymous attacker
 *   Tithe          → weekly auto-donation, 1.5x happiness regen
 *   Jail Prayer    → divine intervention (5% base chance)
 *   Charity Fund   → global pool, server-wide buff
 *   Marriage       → propose, ceremony, blessing, divorce
 *   Public Records → view all marriages
 */
import { useState, useEffect, useCallback, useRef } from "react";
import Shell from "../components/Shell";
import Icon from "../components/ui/Icon";
import { Modal } from "../components/ui/Modal";
import { Skeleton } from "../components/ui/Skeleton";
import { useAuth } from "../hooks/useAuth";
import { churchAPI } from "../services/church";
import type { ChurchStatus, RingType, MarriageRecord } from "../services/church";
import { toast } from "../utils/toast";
import { userEvents } from "../utils/userEvents";
import "../styles/Church.css";

// ─── Helpers ──────────────────────────────────────────────────

function fmt(n: string | number): string {
  return `$${Number(n).toLocaleString()}`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric", month: "short", day: "numeric",
  });
}

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Now";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const RING_EMOJIS: Record<string, string> = {
  plastic:  "⚪",
  silver:   "🪙",
  gold:     "🥇",
  diamond:  "💎",
  platinum: "⬜",
  ruby:     "❤️",
};

const RING_COLORS: Record<string, string> = {
  grey:    "#9ca3af",
  silver:  "#c0c0c0",
  gold:    "#fbbf24",
  blue:    "#60a5fa",
  white:   "#e5e7eb",
  red:     "#ef4444",
};

type MainTab = "status" | "services" | "marriage" | "records";

// ─────────────────────────────────────────────────────────────

export default function Church() {
  const { user } = useAuth();
  const [tab, setTab] = useState<MainTab>("status");

  // Status
  const [status, setStatus] = useState<ChurchStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Records
  const [records, setRecords] = useState<MarriageRecord[]>([]);
  const [recordsTotal, setRecordsTotal] = useState(0);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsLoading, setRecordsLoading] = useState(false);

  // Confession
  const [confessAmount, setConfessAmount] = useState("");
  const [confessing, setConfessing] = useState(false);

  // Tithe
  const [titheAmount, setTitheAmount] = useState("");
  const [titheSubmitting, setTitheSubmitting] = useState(false);

  // Jail prayer
  const [praying, setPraying] = useState(false);
  const [prayResult, setPrayResult] = useState<{
    succeeded: boolean; message: string; nextChance: number;
  } | null>(null);

  // Charity
  const [charityAmount, setCharityAmount] = useState("");
  const [charitySubmitting, setCharitySubmitting] = useState(false);

  // Marriage proposal
  const [proposeOpen, setProposeOpen] = useState(false);
  const [proposeRecipient, setProposeRecipient] = useState("");
  const [proposeRing, setProposeRing] = useState("plastic");
  const [proposeMessage, setProposeMessage] = useState("");
  const [proposing, setProposing] = useState(false);

  // Ceremony
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  const [ceremonyProposalId, setCeremonyProposalId] = useState<number | null>(null);
  const [ceremonyDonation, setCeremonyDonation] = useState("10000");
  const [ceremonySubmitting, setCeremonySubmitting] = useState(false);

  // Divorce confirm
  const [divorceOpen, setDivorceOpen] = useState(false);
  const [divorcing, setDivorcing] = useState(false);

  // Attack reveal
  const [revealAttackId, setRevealAttackId] = useState("");
  const [revealing, setRevealing] = useState(false);
  const [revealResult, setRevealResult] = useState<{
    revealed: boolean; attackerName: string | null;
  } | null>(null);

  // ─── Loaders ────────────────────────────────────────────────

  const statusRef = useRef<() => void>(() => {});
  const loadStatus = useCallback(() => {
    setStatusLoading(true);
    churchAPI.getStatus()
      .then(setStatus)
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to load church"))
      .finally(() => setStatusLoading(false));
  }, []);
  useEffect(() => { statusRef.current = loadStatus; }, [loadStatus]);

  const recordsRef = useRef<(p: number) => void>(() => {});
  const loadRecords = useCallback((page = 1) => {
    setRecordsLoading(true);
    churchAPI.getRecords(page)
      .then((r) => {
        setRecords(r.data);
        setRecordsTotal(r.pagination.total);
        setRecordsPage(page);
      })
      .catch(() => {})
      .finally(() => setRecordsLoading(false));
  }, []);
  useEffect(() => { recordsRef.current = loadRecords; }, [loadRecords]);

  useEffect(() => {
    if (tab === "status" || tab === "services" || tab === "marriage") {
      statusRef.current();
    }
    if (tab === "records") {
      recordsRef.current(1);
    }
  }, [tab]);

  // ─── Actions ────────────────────────────────────────────────

  const handleConfess = async () => {
    const amount = parseInt(confessAmount, 10);
    if (isNaN(amount) || amount < 5000) {
      toast.error("Minimum confession is $5,000");
      return;
    }
    setConfessing(true);
    try {
      const r = await churchAPI.confess(amount);
      toast.success(`Confession heard. +${r.trustGained} trust. Come back in 24h.`);
      setConfessAmount("");
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Confession failed");
    } finally { setConfessing(false); }
  };

  const handleTithe = async () => {
    const amount = parseInt(titheAmount, 10);
    if (isNaN(amount) || amount < 1000) {
      toast.error("Minimum tithe is $1,000/week");
      return;
    }
    setTitheSubmitting(true);
    try {
      const r = await churchAPI.setupTithe(amount);
      toast.success(r.message);
      setTitheAmount("");
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Tithe failed");
    } finally { setTitheSubmitting(false); }
  };

  const handleCancelTithe = async () => {
    try {
      const r = await churchAPI.cancelTithe();
      toast.success(r.message);
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to cancel tithe");
    }
  };

  const handlePray = async () => {
    setPraying(true);
    setPrayResult(null);
    try {
      const r = await churchAPI.pray();
      setPrayResult({ succeeded: r.succeeded, message: r.message, nextChance: r.nextChance });
      if (r.succeeded) {
        toast.success("A miracle! You are free.");
        userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      } else {
        toast.error("Your prayer was not answered this time.");
      }
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Prayer failed");
    } finally { setPraying(false); }
  };

  const handleCharityDonate = async () => {
    const amount = parseInt(charityAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    setCharitySubmitting(true);
    try {
      const r = await churchAPI.donateToCharity(amount);
      if (r.buffTriggered) {
        toast.success("🎉 Threshold reached! Divine Providence buff is active for 48 hours!");
      } else {
        toast.success(`Donated ${fmt(amount)} to the Church charity fund.`);
      }
      setCharityAmount("");
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Donation failed");
    } finally { setCharitySubmitting(false); }
  };

  const handlePropose = async () => {
    if (!proposeRecipient.trim()) return;
    setProposing(true);
    try {
      const r = await churchAPI.propose(
        proposeRecipient.trim(), proposeRing,
        proposeMessage.trim() || undefined
      );
      toast.success(r.message);
      setProposeOpen(false);
      setProposeRecipient(""); setProposeRing("plastic"); setProposeMessage("");
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Proposal failed");
    } finally { setProposing(false); }
  };

  const handleRespond = async (proposalId: number, response: "accepted" | "rejected" | "delayed") => {
    try {
      const r = await churchAPI.respond(proposalId, response);
      toast.success(r.message);
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to respond");
    }
  };

  const handleCeremony = async () => {
    if (!ceremonyProposalId) return;
    const donation = parseInt(ceremonyDonation, 10);
    setCeremonySubmitting(true);
    try {
      const r = await churchAPI.completeCeremony(ceremonyProposalId, donation);
      toast.success(r.message);
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      setCeremonyOpen(false);
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Ceremony failed");
    } finally { setCeremonySubmitting(false); }
  };

  const handleRenewBlessing = async () => {
    try {
      const r = await churchAPI.renewBlessing();
      toast.success(r.message);
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to renew blessing");
    }
  };

  const handleDivorce = async () => {
    setDivorcing(true);
    try {
      const r = await churchAPI.divorce();
      toast.success(r.message);
      setDivorceOpen(false);
      statusRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Divorce failed");
    } finally { setDivorcing(false); }
  };

  const handleReveal = async () => {
    const id = parseInt(revealAttackId, 10);
    if (isNaN(id) || id <= 0) { toast.error("Enter a valid attack ID"); return; }
    setRevealing(true);
    setRevealResult(null);
    try {
      const r = await churchAPI.revealAttacker(id);
      setRevealResult({ revealed: r.revealed, attackerName: r.attackerName });
      if (r.revealed && r.attackerName) {
        toast.success(`Revealed: ${r.attackerName} attacked you.`);
      } else {
        toast.error("The Church could not identify your attacker.");
      }
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Reveal failed");
    } finally { setRevealing(false); }
  };

  // ─── Computed ────────────────────────────────────────────────

  const isInJail  = !!(user?.jailUntil && new Date(user.jailUntil) > new Date());
  const isMarried = !!status?.marriage;
  const hasPending = (status?.pendingProposals.length ?? 0) > 0;
  const hasSent    = (status?.sentProposals.length ?? 0) > 0;
  const charityPct = status?.charityPool
    ? Math.min(100, Math.round(
        (Number(status.charityPool.total_donated ?? (status.charityPool as unknown as { totalPool: string }).totalPool) /
         Number(status.charityPool.threshold ?? "100000000")) * 100
      ))
    : 0;

  const recordsTotalPages = Math.ceil(recordsTotal / 20);

  // ─── Render ──────────────────────────────────────────────────

  return (
    <Shell>
      <div className="church-container">

        {/* Header */}
        <div className="church-header">
          <h1 className="church-title">
            <Icon name="church" size={26} className="icon-accent" /> Church of the Undercity
          </h1>
          <p className="church-desc">
            Seek confession, find peace, and build bonds that transcend the streets.
            {status?.isChurchDay && (
              <span className="church-day-badge">✨ CHURCH DAY — Weddings are free today!</span>
            )}
          </p>
        </div>

        {/* Main tabs */}
        <div className="church-tabs">
          {([
            { key: "status",   label: "The Altar",   icon: "church"     },
            { key: "services", label: "Services",     icon: "pray"       },
            { key: "marriage", label: "Marriage",     icon: "ring"       },
            { key: "records",  label: "Public Records", icon: "history"  },
          ] as { key: MainTab; label: string; icon: string }[]).map((t) => (
            <button
              key={t.key}
              className={`church-tab ${tab === t.key ? "active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
              {t.key === "marriage" && hasPending && (
                <span className="church-tab-badge">{status?.pendingProposals.length}</span>
              )}
            </button>
          ))}
        </div>

        {/* ══════════════════════════════════════════════════
            THE ALTAR TAB
        ══════════════════════════════════════════════════ */}
        {tab === "status" && (
          <div className="church-panel">
            {statusLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <>
                {/* Church day info */}
                <div className="church-info-card">
                  <div className="church-info-row">
                    <span className="church-info-label">Church Day</span>
                    <span className={`church-info-value ${status?.isChurchDay ? "church-day-active" : ""}`}>
                      {status?.isChurchDay
                        ? "✨ Today is Church Day!"
                        : `Next: ${status?.nextChurchDay ? fmtDate(status.nextChurchDay) : "Sunday"}`}
                    </span>
                  </div>
                  <p className="church-info-note">
                    On Church Day (every Sunday), wedding ceremonies are free.
                    Donations still apply.
                  </p>
                </div>

                {/* Marriage status */}
                {status?.marriage ? (
                  <div className="church-marriage-card">
                    <div className="church-marriage-header">
                      <span className="church-marriage-icon">
                        {RING_EMOJIS[status.marriage.ring_slug] ?? "💍"}
                      </span>
                      <div>
                        <div className="church-marriage-title">
                          Married to{" "}
                          <strong>
                            {status.marriage.player1_id === user?.id
                              ? status.marriage.player2_name
                              : status.marriage.player1_name}
                          </strong>
                        </div>
                        <div className="church-marriage-sub">
                          {status.marriage.ring_name} ·{" "}
                          Gift: {fmt(status.marriage.wedding_donation)} ·{" "}
                          {status.marriage.days_together ?? 0} days together
                        </div>
                        <div className="church-marriage-date">
                          Since {fmtDate(status.marriage.wedding_date)}
                          {status.marriage.is_church_day_wedding && " ✨ Church Day wedding"}
                          {status.marriage.honeymoon_completed && " 🌺 Honeymooned in Hawaii"}
                        </div>
                      </div>
                    </div>

                    {/* Blessing status */}
                    <div className="church-blessing-status">
                      {status.marriage.blessing_expires_at &&
                       new Date(status.marriage.blessing_expires_at) > new Date() ? (
                        <div className="church-blessing-active">
                          ✅ Sacred Union blessing active — expires {fmtDate(status.marriage.blessing_expires_at)}
                          <br />
                          <small>+10% crime rewards · +5% XP</small>
                        </div>
                      ) : (
                        <div className="church-blessing-expired">
                          ⚠️ Blessing expired — both must visit church today to renew
                        </div>
                      )}
                      <button
                        className="church-renew-btn"
                        onClick={() => void handleRenewBlessing()}
                      >
                        Renew Blessing
                      </button>
                    </div>

                    <div className="church-marriage-actions">
                      <button
                        className="church-divorce-btn"
                        onClick={() => setDivorceOpen(true)}
                      >
                        File for Divorce
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="church-no-marriage">
                    <span className="church-no-marriage-icon">💍</span>
                    <p>You are not married. Find your partner and propose in the Marriage tab.</p>
                  </div>
                )}

                {/* Charity pool preview */}
                {status?.charityPool && (
                  <div className="church-charity-preview">
                    <div className="church-charity-header">
                      <Icon name="community" size={16} className="icon-accent" />
                      <span>Community Charity Fund</span>
                      <span className="church-charity-pct">{charityPct}%</span>
                    </div>
                    <div className="church-bar-track">
                      <div className="church-bar-fill" style={{ width: `${charityPct}%` }} />
                    </div>
                    <p className="church-charity-note">
                      {fmt((status.charityPool as unknown as { totalPool: string }).totalPool ?? "0")} of{" "}
                      {fmt(status.charityPool.threshold)} raised.
                      At 100%, all players get Divine Providence buff for 48h.
                    </p>
                  </div>
                )}

                {/* Quote */}
                <div className="church-quote-card">
                  <p className="church-quote">
                    "The church doors are always open. Whether you seek forgiveness or simply
                    a moment of quiet, you are welcome here."
                  </p>
                  <span className="church-quote-author">— Father Matthias</span>
                </div>
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            SERVICES TAB
        ══════════════════════════════════════════════════ */}
        {tab === "services" && (
          <div className="church-panel">
            {statusLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <div className="church-services-grid">

                {/* Confession */}
                <div className="church-service-card">
                  <div className="church-service-header">
                    <Icon name="confession" size={20} className="icon-accent" />
                    <div>
                      <h3 className="church-service-title">Confession</h3>
                      <p className="church-service-desc">
                        Donate to the church and receive trust score recovery.
                        24-hour cooldown. Minimum $5,000.
                      </p>
                    </div>
                  </div>
                  {status?.confesssionCooldown ? (
                    <div className="church-cooldown">
                      ⏳ Available in {timeLeft(status.confesssionCooldown)}
                    </div>
                  ) : (
                    <div className="church-service-form">
                      <input
                        className="church-input"
                        type="number"
                        min={5000}
                        placeholder="Donation amount ($5,000+)"
                        value={confessAmount}
                        onChange={(e) => setConfessAmount(e.target.value)}
                      />
                      <button
                        className="church-service-btn"
                        disabled={confessing || !confessAmount}
                        onClick={() => void handleConfess()}
                      >
                        {confessing ? "Confessing..." : "Confess"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Tithe */}
                <div className="church-service-card">
                  <div className="church-service-header">
                    <Icon name="tithe" size={20} className="icon-accent" />
                    <div>
                      <h3 className="church-service-title">Tithe</h3>
                      <p className="church-service-desc">
                        Set up weekly auto-donation. Receive 1.5x passive happiness regeneration
                        while active. Minimum $1,000/week.
                      </p>
                    </div>
                  </div>
                  {status?.activeTithe ? (
                    <div className="church-tithe-active">
                      <div className="church-tithe-info">
                        ✅ Active: {fmt(status.activeTithe.weekly_amount)}/week<br />
                        <small>Next: {fmtDate(status.activeTithe.next_deduction_at)}</small>
                      </div>
                      <button
                        className="church-cancel-btn"
                        onClick={() => void handleCancelTithe()}
                      >
                        Cancel Tithe
                      </button>
                    </div>
                  ) : (
                    <div className="church-service-form">
                      <input
                        className="church-input"
                        type="number"
                        min={1000}
                        placeholder="Weekly amount ($1,000+)"
                        value={titheAmount}
                        onChange={(e) => setTitheAmount(e.target.value)}
                      />
                      <button
                        className="church-service-btn"
                        disabled={titheSubmitting || !titheAmount}
                        onClick={() => void handleTithe()}
                      >
                        {titheSubmitting ? "Setting up..." : "Start Tithe"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Divine Intervention */}
                <div className="church-service-card">
                  <div className="church-service-header">
                    <Icon name="pray" size={20} className="icon-accent" />
                    <div>
                      <h3 className="church-service-title">Divine Intervention</h3>
                      <p className="church-service-desc">
                        Pray for early release from jail. $10,000 per attempt.
                        5% base chance, +2% per failed attempt (max 25%).
                        Not available in federal jail.
                      </p>
                    </div>
                  </div>
                  {status?.jailPrayerCooldown ? (
                    <div className="church-cooldown">
                      ⏳ Pray again in {timeLeft(status.jailPrayerCooldown)}
                    </div>
                  ) : !isInJail ? (
                    <div className="church-service-disabled">
                      You are not in jail. The Lord rewards those who need it most.
                    </div>
                  ) : (
                    <div>
                      <button
                        className="church-service-btn"
                        disabled={praying}
                        onClick={() => void handlePray()}
                      >
                        {praying ? "Praying..." : "Pray for Release ($10,000)"}
                      </button>
                      {prayResult && (
                        <div className={`church-pray-result ${prayResult.succeeded ? "success" : "fail"}`}>
                          {prayResult.message}
                          {!prayResult.succeeded && (
                            <div className="church-next-chance">
                              Next attempt: {prayResult.nextChance}% chance
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Charity Donation */}
                <div className="church-service-card">
                  <div className="church-service-header">
                    <Icon name="community" size={20} className="icon-accent" />
                    <div>
                      <h3 className="church-service-title">Charity Fund</h3>
                      <p className="church-service-desc">
                        Donate to the community pool. When it reaches $100M,
                        all players receive Divine Providence buff for 48 hours.
                      </p>
                    </div>
                  </div>
                  <div className="church-charity-bar-mini">
                    <div className="church-bar-track">
                      <div className="church-bar-fill" style={{ width: `${charityPct}%` }} />
                    </div>
                    <span className="church-charity-pct-label">{charityPct}% full</span>
                  </div>
                  <div className="church-service-form">
                    <input
                      className="church-input"
                      type="number"
                      min={1}
                      placeholder="Donation amount"
                      value={charityAmount}
                      onChange={(e) => setCharityAmount(e.target.value)}
                    />
                    <button
                      className="church-service-btn"
                      disabled={charitySubmitting || !charityAmount}
                      onClick={() => void handleCharityDonate()}
                    >
                      {charitySubmitting ? "Donating..." : "Donate"}
                    </button>
                  </div>
                </div>

                {/* Attack Reveal */}
                <div className="church-service-card">
                  <div className="church-service-header">
                    <Icon name="attack" size={20} className="icon-error" />
                    <div>
                      <h3 className="church-service-title">Anonymous Investigation</h3>
                      <p className="church-service-desc">
                        Pay $25,000 to investigate who attacked you anonymously.
                        65% chance of successful identification.
                      </p>
                    </div>
                  </div>
                  <div className="church-service-form">
                    <input
                      className="church-input"
                      type="number"
                      min={1}
                      placeholder="Attack ID (from attack log)"
                      value={revealAttackId}
                      onChange={(e) => setRevealAttackId(e.target.value)}
                    />
                    <button
                      className="church-service-btn"
                      disabled={revealing || !revealAttackId}
                      onClick={() => void handleReveal()}
                    >
                      {revealing ? "Investigating..." : "Investigate ($25,000)"}
                    </button>
                  </div>
                  {revealResult && (
                    <div className={`church-reveal-result ${revealResult.revealed ? "success" : "fail"}`}>
                      {revealResult.revealed && revealResult.attackerName
                        ? `🔍 Identified: ${revealResult.attackerName} attacked you.`
                        : "❓ The Church could not identify your attacker. Try again."}
                    </div>
                  )}
                </div>

              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            MARRIAGE TAB
        ══════════════════════════════════════════════════ */}
        {tab === "marriage" && (
          <div className="church-panel">
            {statusLoading ? (
              <Skeleton width={300} height={4} />
            ) : (
              <>
                {/* Pending proposals received */}
                {hasPending && (
                  <div className="church-section">
                    <h3 className="church-section-title">
                      💌 Proposals Received ({status?.pendingProposals.length})
                    </h3>
                    {status?.pendingProposals.map((p) => (
                      <div key={p.id} className="church-proposal-card">
                        <div className="church-proposal-header">
                          <span className="church-proposal-ring">
                            {RING_EMOJIS[p.ring_slug] ?? "💍"} {p.ring_name}
                          </span>
                          <span className="church-proposal-from">
                            from <strong>{p.proposer_name}</strong>
                          </span>
                          <span className="church-proposal-expires">
                            Expires {timeLeft(p.expires_at)}
                          </span>
                        </div>
                        {p.message && (
                          <p className="church-proposal-message">"{p.message}"</p>
                        )}
                        <div className="church-proposal-actions">
                          <button
                            className="church-accept-btn"
                            onClick={() => void handleRespond(p.id, "accepted")}
                          >
                            Accept
                          </button>
                          <button
                            className="church-delay-btn"
                            onClick={() => void handleRespond(p.id, "delayed")}
                          >
                            Need Time (7 more days)
                          </button>
                          <button
                            className="church-reject-btn"
                            onClick={() => void handleRespond(p.id, "rejected")}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Accepted proposals — ready for ceremony */}
                {status?.sentProposals
                  .filter((p) => p.status === "accepted")
                  .map((p) => (
                    <div key={p.id} className="church-ceremony-ready">
                      <Icon name="church" size={20} className="icon-accent" />
                      <div>
                        <strong>{p.recipient_name}</strong> accepted your proposal!
                        Visit the church together to complete the ceremony.
                      </div>
                      <button
                        className="church-service-btn"
                        onClick={() => {
                          setCeremonyProposalId(p.id);
                          setCeremonyOpen(true);
                        }}
                      >
                        Complete Ceremony
                      </button>
                    </div>
                  ))}

                {/* Sent proposals */}
                {hasSent && (
                  <div className="church-section">
                    <h3 className="church-section-title">💌 Proposals Sent</h3>
                    {status?.sentProposals.map((p) => (
                      <div key={p.id} className="church-sent-proposal">
                        <span>
                          {RING_EMOJIS[p.ring_slug] ?? "💍"} Proposed to{" "}
                          <strong>{p.recipient_name}</strong>
                        </span>
                        <span className="church-proposal-expires">
                          Expires {timeLeft(p.expires_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Ring shop */}
                <div className="church-section">
                  <h3 className="church-section-title">💍 Ring Shop</h3>
                  <p className="church-section-note">
                    Choose a ring to propose. The ring cost is also the divorce settlement
                    if you file for divorce. Rings are also found at the Jewelry Store,
                    City Map, and Black Market.
                  </p>
                  <div className="church-rings-grid">
                    {status?.rings.map((ring) => (
                      <div
                        key={ring.id}
                        className={`church-ring-card church-ring-${ring.rarity}`}
                        style={{ borderColor: RING_COLORS[ring.icon_color] }}
                      >
                        <span className="church-ring-emoji">{RING_EMOJIS[ring.slug] ?? "💍"}</span>
                        <span className="church-ring-name">{ring.name}</span>
                        <span
                          className="church-ring-rarity"
                          style={{ color: RING_COLORS[ring.icon_color] }}
                        >
                          {ring.rarity}
                        </span>
                        <span className="church-ring-cost">{fmt(ring.cost)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Propose button */}
                {!isMarried && (
                  <div className="church-section">
                    <button
                      className="church-propose-btn"
                      onClick={() => setProposeOpen(true)}
                    >
                      💍 Propose Marriage
                    </button>
                    <p className="church-section-note">
                      You must not be married or in a divorce cooldown.
                      {status?.isChurchDay
                        ? " ✨ Today is Church Day — ceremonies are free!"
                        : ` Next free ceremony: ${status?.nextChurchDay ? fmtDate(status.nextChurchDay) : "Sunday"}`}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            PUBLIC RECORDS TAB
        ══════════════════════════════════════════════════ */}
        {tab === "records" && (
          <div className="church-panel">
            <div className="church-section">
              <h3 className="church-section-title">📜 Marriage Records</h3>
              <p className="church-section-note">
                All marriages performed at the Church of the Undercity.
              </p>
            </div>

            {recordsLoading ? (
              <Skeleton width={300} height={4} />
            ) : records.length === 0 ? (
              <div className="church-empty">
                <p>No marriages on record yet. Be the first.</p>
              </div>
            ) : (
              <>
                <div className="church-records-list">
                  {records.map((r) => (
                    <div key={r.marriage_id} className="church-record-row">
                      <div className="church-record-ring">
                        <span style={{ color: RING_COLORS[r.ring_color] }}>
                          {RING_EMOJIS[r.ring_slug] ?? "💍"}
                        </span>
                      </div>
                      <div className="church-record-info">
                        <span className="church-record-couple">
                          {r.player1_name} × {r.player2_name}
                        </span>
                        <span className="church-record-meta">
                          {r.ring_name} · Gift: {fmt(r.wedding_donation)} ·{" "}
                          {fmtDate(r.wedding_date)}
                          {r.is_church_day_wedding && " ✨"}
                          {r.honeymoon_completed && " 🌺"}
                        </span>
                      </div>
                      <div className="church-record-status">
                        <span className={`church-record-badge church-record-${r.status}`}>
                          {r.status === "active"
                            ? `💑 ${r.days_together ?? 0}d`
                            : r.status === "divorced"
                            ? "💔 Divorced"
                            : "🕊️ Widowed"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {recordsTotalPages > 1 && (
                  <div className="church-pagination">
                    <button
                      className="church-page-btn"
                      disabled={recordsPage <= 1}
                      onClick={() => recordsRef.current(recordsPage - 1)}
                    >
                      Prev
                    </button>
                    <span>Page {recordsPage} of {recordsTotalPages}</span>
                    <button
                      className="church-page-btn"
                      disabled={recordsPage >= recordsTotalPages}
                      onClick={() => recordsRef.current(recordsPage + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ── PROPOSE MODAL ── */}
      <Modal
        isOpen={proposeOpen}
        onClose={() => { if (!proposing) setProposeOpen(false); }}
        title="Propose Marriage"
        titleId="propose-modal"
      >
        <div className="church-modal-form">
          <div className="church-form-field">
            <label className="church-label">Player Username</label>
            <input
              className="church-input"
              placeholder="Who do you want to marry?"
              value={proposeRecipient}
              onChange={(e) => setProposeRecipient(e.target.value)}
            />
          </div>
          <div className="church-form-field">
            <label className="church-label">Ring</label>
            <select
              className="church-select"
              value={proposeRing}
              onChange={(e) => setProposeRing(e.target.value)}
            >
              {status?.rings.map((ring) => (
                <option key={ring.slug} value={ring.slug}>
                  {RING_EMOJIS[ring.slug]} {ring.name} — {fmt(ring.cost)}
                </option>
              ))}
            </select>
          </div>
          <div className="church-form-field">
            <label className="church-label">Message (optional)</label>
            <textarea
              className="church-textarea"
              placeholder="A few words..."
              rows={3}
              maxLength={300}
              value={proposeMessage}
              onChange={(e) => setProposeMessage(e.target.value)}
            />
          </div>
          <p className="church-modal-note">
            Ring cost ({fmt(status?.rings.find((r) => r.slug === proposeRing)?.cost ?? "0")})
            will be deducted from your wallet. If rejected, cost is refunded.
            If you divorce, the settlement goes to your spouse.
          </p>
          <div className="church-modal-actions">
            <button
              className="church-service-btn"
              disabled={proposing || !proposeRecipient.trim()}
              onClick={() => void handlePropose()}
            >
              {proposing ? "Proposing..." : "Send Proposal 💍"}
            </button>
            <button
              className="church-cancel-btn"
              disabled={proposing}
              onClick={() => setProposeOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── CEREMONY MODAL ── */}
      <Modal
        isOpen={ceremonyOpen}
        onClose={() => { if (!ceremonySubmitting) setCeremonyOpen(false); }}
        title="Wedding Ceremony"
        titleId="ceremony-modal"
      >
        <div className="church-modal-form">
          {status?.isChurchDay && (
            <div className="church-day-notice">
              ✨ Church Day! The ceremony itself is blessed and free today.
            </div>
          )}
          <div className="church-form-field">
            <label className="church-label">Wedding Donation ($10,000 — $1,000,000,000)</label>
            <input
              className="church-input"
              type="number"
              min={10000}
              max={1000000000}
              placeholder="How much will you donate?"
              value={ceremonyDonation}
              onChange={(e) => setCeremonyDonation(e.target.value)}
            />
          </div>
          <p className="church-modal-note">
            This donation is your wedding gift to the church. It is also the divorce settlement —
            if you file for divorce, this amount goes to your spouse.
            Flex hard. The city is watching.
          </p>
          <div className="church-modal-actions">
            <button
              className="church-service-btn"
              disabled={ceremonySubmitting}
              onClick={() => void handleCeremony()}
            >
              {ceremonySubmitting ? "Completing ceremony..." : "Complete Ceremony 🎊"}
            </button>
            <button
              className="church-cancel-btn"
              disabled={ceremonySubmitting}
              onClick={() => setCeremonyOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── DIVORCE MODAL ── */}
      <Modal
        isOpen={divorceOpen}
        onClose={() => { if (!divorcing) setDivorceOpen(false); }}
        title="File for Divorce"
        titleId="divorce-modal"
      >
        <div className="church-modal-form">
          {status?.marriage && (
            <>
              <p className="church-modal-warning">
                ⚠️ Are you sure you want to divorce{" "}
                <strong>
                  {status.marriage.player1_id === user?.id
                    ? status.marriage.player2_name
                    : status.marriage.player1_name}
                </strong>?
              </p>
              <p className="church-modal-note">
                Your wedding gift of{" "}
                <strong>{fmt(status.marriage.wedding_donation)}</strong>{" "}
                will be transferred to your spouse. You will have a 1-week
                remarriage cooldown. This cannot be undone.
              </p>
            </>
          )}
          <div className="church-modal-actions">
            <button
              className="church-divorce-confirm-btn"
              disabled={divorcing}
              onClick={() => void handleDivorce()}
            >
              {divorcing ? "Processing..." : "Confirm Divorce 💔"}
            </button>
            <button
              className="church-cancel-btn"
              disabled={divorcing}
              onClick={() => setDivorceOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

    </Shell>
  );
}
