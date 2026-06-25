/**
 * Bank.tsx — Complete Undercity Banking System
 *
 * Bank 1 — The Vault:     Lock money, earn exponential interest (1%→6%), manual claim
 * Bank 2 — City Vault:    Dead storage, no interest, 0.75% withdrawal fee, money sink
 * Bank 3-6 — Overseas:    Interest = half of Vault rates, no withdrawal fee, economic pressure
 */
import { useState, useEffect, useCallback, useRef } from "react";
import Shell from "../components/Shell";
import Icon from "../components/ui/Icon";
import { Modal } from "../components/ui/Modal";
import { Skeleton } from "../components/ui/Skeleton";
import { bankAPI } from "../services/bank";
import type {
  WalletBalance, BankTransaction, VaultDeposit,
  VaultRateInfo, CityVaultAccount, OverseasBank, OverseasAccount,
} from "../services/bank";
import { toast } from "../utils/toast";
import { userEvents } from "../utils/userEvents";
import "../styles/Bank.css";

// ─── Helpers ─────────────────────────────────────────────────

function fmt(n: string | number | bigint): string {
  try {
    return `$${BigInt(Math.floor(Number(n))).toLocaleString()}`;
  } catch {
    return `$${Number(n).toLocaleString()}`;
  }
}

function fmtDate(s: string): string {
  return new Date(s).toLocaleDateString("en-US", {
    month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Ready to claim";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  if (d > 0) return `${d}d ${h}h left`;
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m left`;
}

const TX_LABELS: Record<string, string> = {
  deposit: "Deposit", withdraw: "Withdraw",
  transfer_in: "Transfer In", transfer_out: "Transfer Out",
  crime_reward: "Crime Reward", crime_penalty: "Crime Penalty",
  market_sale: "Market Sale", market_purchase: "Market Purchase",
  referral_bonus: "Referral Bonus", admin_adjust: "Admin Adjust",
  item_use: "Item Use", tax: "Tax",
};

type MainTab = "wallet" | "vault" | "city-vault" | "overseas";

// ─────────────────────────────────────────────────────────────

export default function Bank() {
  const [tab, setTab] = useState<MainTab>("wallet");

  // Wallet
  const [wallet, setWallet]       = useState<WalletBalance | null>(null);
  const [txHistory, setTxHistory] = useState<BankTransaction[]>([]);
  const [txTotal, setTxTotal]     = useState(0);
  const [txPage, setTxPage]       = useState(1);
  const [walletLoading, setWalletLoading] = useState(true);
  const [txUsername, setTxUsername] = useState("");
  const [txAmount, setTxAmount]     = useState("");
  const [txSubmitting, setTxSubmitting] = useState(false);
  const [confirmTransfer, setConfirmTransfer] = useState(false);

  // Vault (Bank 1)
  const [vaultDeposits, setVaultDeposits] = useState<VaultDeposit[]>([]);
  const [vaultRates, setVaultRates]       = useState<VaultRateInfo[]>([]);
  const [vaultLoading, setVaultLoading]   = useState(false);
  const [vaultAmount, setVaultAmount]     = useState("");
  const [vaultWeeks, setVaultWeeks]       = useState(1);
  const [vaultSubmitting, setVaultSubmitting] = useState(false);
  const [claimingId, setClaimingId]       = useState<number | null>(null);
  const [confirmVault, setConfirmVault]   = useState(false);

  // City Vault (Bank 2)
  const [cityVault, setCityVault]         = useState<CityVaultAccount | null>(null);
  const [cityVaultLoading, setCityVaultLoading] = useState(false);
  const [cityVaultAmount, setCityVaultAmount]   = useState("");
  const [cityVaultAction, setCityVaultAction]   = useState<"deposit" | "withdraw">("deposit");
  const [cityVaultSubmitting, setCityVaultSubmitting] = useState(false);
  const [confirmCityVault, setConfirmCityVault] = useState(false);

  // Overseas (Banks 3-6)
  const [overseasBanks, setOverseasBanks]       = useState<OverseasBank[]>([]);
  const [overseasAccounts, setOverseasAccounts] = useState<OverseasAccount[]>([]);
  const [overseasLoading, setOverseasLoading]   = useState(false);
  const [selectedBank, setSelectedBank]         = useState<number | null>(null);
  const [overseasAmount, setOverseasAmount]     = useState("");
  const [overseasWeeks, setOverseasWeeks]       = useState(1);
  const [overseasSubmitting, setOverseasSubmitting] = useState(false);
  const [confirmOverseas, setConfirmOverseas]   = useState(false);
  const [overseasRates, setOverseasRates]       = useState<VaultRateInfo[]>([]);

  // ─── Loaders ──────────────────────────────────────────────

  const walletRef = useRef<(page?: number) => void>(() => {});
  const loadWallet = useCallback((page = 1) => {
    setWalletLoading(true);
    bankAPI.getWallet()
      .then((r) => {
        setWallet(r.wallet);
        setTxHistory(r.history.data);
        setTxTotal(r.history.total);
        setTxPage(page);
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to load wallet"))
      .finally(() => setWalletLoading(false));
  }, []);
  useEffect(() => { walletRef.current = loadWallet; }, [loadWallet]);

  const vaultRef = useRef<() => void>(() => {});
  const loadVault = useCallback(() => {
    setVaultLoading(true);
    bankAPI.getVault()
      .then((r) => { setVaultDeposits(r.deposits); setVaultRates(r.rates); })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to load vault"))
      .finally(() => setVaultLoading(false));
  }, []);
  useEffect(() => { vaultRef.current = loadVault; }, [loadVault]);

  const cityVaultRef = useRef<() => void>(() => {});
  const loadCityVault = useCallback(() => {
    setCityVaultLoading(true);
    bankAPI.getCityVault()
      .then((r) => setCityVault(r.account))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to load city vault"))
      .finally(() => setCityVaultLoading(false));
  }, []);
  useEffect(() => { cityVaultRef.current = loadCityVault; }, [loadCityVault]);

  const overseasRef = useRef<() => void>(() => {});
  const loadOverseas = useCallback(() => {
    setOverseasLoading(true);
    bankAPI.getOverseas()
      .then((r) => {
        setOverseasBanks(r.banks);
        setOverseasAccounts(r.accounts);
        setOverseasRates(r.rates);
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to load overseas banks"))
      .finally(() => setOverseasLoading(false));
  }, []);
  useEffect(() => { overseasRef.current = loadOverseas; }, [loadOverseas]);

  useEffect(() => {
    if (tab === "wallet")     walletRef.current();
    if (tab === "vault")      vaultRef.current();
    if (tab === "city-vault") cityVaultRef.current();
    if (tab === "overseas")   overseasRef.current();
  }, [tab]);

  // ─── Actions ──────────────────────────────────────────────

  const handleTransfer = async () => {
    const amount = parseInt(txAmount, 10);
    if (!txUsername.trim() || isNaN(amount) || amount <= 0) return;
    setTxSubmitting(true);
    try {
      const r = await bankAPI.transfer(txUsername.trim(), amount);
      toast.success(`Sent ${fmt(amount)} to ${r.recipient.username} (tax: ${fmt(r.taxPaid)})`);
      setTxUsername(""); setTxAmount(""); setConfirmTransfer(false);
      userEvents.emit({ money: parseInt(r.sender.money, 10) });
      walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Transfer failed");
    } finally { setTxSubmitting(false); }
  };

  const handleVaultDeposit = async () => {
    const amount = parseInt(vaultAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    setVaultSubmitting(true);
    try {
      const r = await bankAPI.vaultDeposit(amount, vaultWeeks);
      toast.success(r.message);
      setVaultAmount(""); setConfirmVault(false);
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      vaultRef.current(); walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Vault deposit failed");
    } finally { setVaultSubmitting(false); }
  };

  const handleVaultClaim = async (depositId: number) => {
    setClaimingId(depositId);
    try {
      const r = await bankAPI.vaultClaim(depositId);
      toast.success(`Claimed ${fmt(r.payout)}! Money added to wallet.`);
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      vaultRef.current(); walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Claim failed");
    } finally { setClaimingId(null); }
  };

  const handleCityVault = async () => {
    const amount = parseInt(cityVaultAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    setCityVaultSubmitting(true);
    try {
      if (cityVaultAction === "deposit") {
        const r = await bankAPI.cityVaultDeposit(amount);
        toast.success(r.message);
        userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      } else {
        const r = await bankAPI.cityVaultWithdraw(amount);
        toast.success(`${r.message} (fee: ${fmt(r.feePaid)})`);
        userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      }
      setCityVaultAmount(""); setConfirmCityVault(false);
      cityVaultRef.current(); walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "City vault action failed");
    } finally { setCityVaultSubmitting(false); }
  };

  const handleOverseasDeposit = async () => {
    if (!selectedBank) return;
    const amount = parseInt(overseasAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    setOverseasSubmitting(true);
    try {
      const r = await bankAPI.overseasDeposit(selectedBank, amount, overseasWeeks);
      toast.success(r.message);
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      setOverseasAmount(""); setConfirmOverseas(false);
      overseasRef.current(); walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Overseas deposit failed");
    } finally { setOverseasSubmitting(false); }
  };

  const handleOverseasClaim = async (bankId: number, depositId: number) => {
    try {
      const r = await bankAPI.overseasClaim(bankId, depositId);
      toast.success(`Claimed ${fmt(r.payout)} from overseas bank!`);
      userEvents.emit({ money: parseInt(r.walletMoney, 10) });
      overseasRef.current(); walletRef.current();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Claim failed");
    }
  };

  // ─── Computed ─────────────────────────────────────────────

  const txTotalPages    = Math.ceil(txTotal / 20);
  const selectedRate    = vaultRates.find((r) => r.weeks === vaultWeeks);
  const vaultAmountNum  = parseInt(vaultAmount, 10) || 0;
  const projectedPayout = selectedRate
    ? Math.floor(vaultAmountNum * (1 + selectedRate.rate)) : 0;

  const cityVaultAmountNum = parseInt(cityVaultAmount, 10) || 0;
  const cityVaultFee = cityVaultAction === "withdraw"
    ? Math.ceil(cityVaultAmountNum * 0.0075) : 0;

  const selectedOverseasRate = overseasRates.find((r) => r.weeks === overseasWeeks);
  const overseasAmountNum    = parseInt(overseasAmount, 10) || 0;
  const overseasPayout       = selectedOverseasRate
    ? Math.floor(overseasAmountNum * (1 + selectedOverseasRate.rate)) : 0;

  // ─── Render ───────────────────────────────────────────────

  return (
    <Shell>
      <div className="bank-container">

        <div className="bank-header">
          <h1 className="bank-title">
            <Icon name="bank" size={26} className="icon-accent" /> Bank of Undercity
          </h1>
          {wallet && (
            <span className="bank-wallet-quick">
              <Icon name="money" size={13} className="icon-accent" />
              Wallet: {fmt(wallet.money)}
            </span>
          )}
        </div>

        <div className="bank-tabs">
          {([
            { key: "wallet",     icon: "money",   label: "Wallet"      },
            { key: "vault",      icon: "lock",    label: "The Vault"   },
            { key: "city-vault", icon: "shield",  label: "City Vault"  },
            { key: "overseas",   icon: "travel",  label: "Overseas"    },
          ] as { key: MainTab; icon: string; label: string }[]).map((t) => (
            <button
              key={t.key}
              className={`bank-tab ${tab === t.key ? "active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* ══════════════════════════════════════════════════
            WALLET TAB
        ══════════════════════════════════════════════════ */}
        {tab === "wallet" && (
          <div className="bank-panel">
            {walletLoading ? <Skeleton width={300} height={4} /> : (
              <>
                <div className="bank-balance-row">
                  <div className="bank-balance-card">
                    <span className="bank-balance-label">Cash on Hand</span>
                    <span className="bank-balance-value">{fmt(wallet?.money ?? 0)}</span>
                  </div>
                </div>

                <div className="bank-section">
                  <h3 className="bank-section-title">Transfer to Player</h3>
                  <p className="bank-section-note">1% tax on all transfers.</p>
                  <div className="bank-form-row">
                    <input className="bank-input" placeholder="Username"
                      value={txUsername} onChange={(e) => setTxUsername(e.target.value)} />
                    <input className="bank-input" type="number" min={1} placeholder="Amount"
                      value={txAmount} onChange={(e) => setTxAmount(e.target.value)} />
                    <button className="bank-submit-btn"
                      disabled={!txUsername.trim() || !txAmount || txSubmitting}
                      onClick={() => setConfirmTransfer(true)}>
                      Transfer
                    </button>
                  </div>
                </div>

                <div className="bank-section">
                  <h3 className="bank-section-title">Transaction History</h3>
                  {txHistory.length === 0 ? (
                    <p className="bank-empty">No transactions yet.</p>
                  ) : (
                    <>
                      <div className="bank-history-list">
                        {txHistory.map((tx) => (
                          <div key={tx.id} className="bank-history-row">
                            <div className="bank-history-left">
                              <span className={`bank-history-type bank-history-type-${tx.type}`}>
                                {TX_LABELS[tx.type] ?? tx.type}
                              </span>
                              <span className="bank-history-date">{fmtDate(tx.created_at)}</span>
                              {tx.description && (
                                <span className="bank-history-desc">{tx.description}</span>
                              )}
                            </div>
                            <span className={`bank-history-amount ${
                              parseInt(tx.amount) >= 0 ? "bank-amount-positive" : "bank-amount-negative"
                            }`}>
                              {parseInt(tx.amount) >= 0 ? "+" : ""}{fmt(tx.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                      {txTotalPages > 1 && (
                        <div className="bank-pagination">
                          <button className="bank-page-btn" disabled={txPage <= 1}
                            onClick={() => walletRef.current(txPage - 1)}>Prev</button>
                          <span className="bank-page-info">Page {txPage} of {txTotalPages}</span>
                          <button className="bank-page-btn" disabled={txPage >= txTotalPages}
                            onClick={() => walletRef.current(txPage + 1)}>Next</button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            VAULT TAB (Bank 1)
        ══════════════════════════════════════════════════ */}
        {tab === "vault" && (
          <div className="bank-panel">
            <div className="bank-section-desc">
              <Icon name="lock" size={16} className="icon-accent" />
              <div>
                <strong>The Vault</strong> — Lock money for guaranteed exponential returns.
                Money is safe from muggers while locked. Claim manually when matured.
                Cap: {fmt("3000000000")} per player.
                Economic pressure: high global deposits reduce rates for everyone.
              </div>
            </div>

            {vaultLoading ? <Skeleton width={300} height={4} /> : (
              <>
                <div className="bank-section">
                  <h3 className="bank-section-title">New Investment</h3>

                  <div className="vault-rate-grid">
                    {vaultRates.map((r) => (
                      <button key={r.weeks}
                        className={`vault-rate-card ${vaultWeeks === r.weeks ? "active" : ""}`}
                        onClick={() => setVaultWeeks(r.weeks)}>
                        <span className="vault-rate-label">{r.label}</span>
                        <span className="vault-rate-pct">{r.rate_pct}</span>
                      </button>
                    ))}
                  </div>

                  <div className="bank-form-row">
                    <input className="bank-input" type="number" min={1} max={3000000000}
                      placeholder="Amount to lock" value={vaultAmount}
                      onChange={(e) => setVaultAmount(e.target.value)} />
                    <button className="bank-submit-btn"
                      disabled={!vaultAmount || vaultAmountNum <= 0 || vaultSubmitting}
                      onClick={() => setConfirmVault(true)}>
                      Lock Funds
                    </button>
                  </div>

                  {vaultAmountNum > 0 && selectedRate && (
                    <div className="vault-preview">
                      <span>Invest: <strong>{fmt(vaultAmountNum)}</strong></span>
                      <span>Receive: <strong>{fmt(projectedPayout)}</strong></span>
                      <span>Gain: <strong className="bank-amount-positive">
                        +{fmt(projectedPayout - vaultAmountNum)}
                      </strong></span>
                      <span>Lock: <strong>{selectedRate.label}</strong></span>
                    </div>
                  )}
                </div>

                <div className="bank-section">
                  <h3 className="bank-section-title">
                    Your Deposits ({vaultDeposits.filter((d) => d.status === "active" || d.status === "claimable").length})
                  </h3>

                  {vaultDeposits.length === 0 ? (
                    <p className="bank-empty">No deposits yet. Lock money above to start earning.</p>
                  ) : (
                    <div className="vault-deposits-list">
                      {vaultDeposits.map((dep) => {
                        const matured = dep.status === "claimable" ||
                          (dep.status === "active" && new Date(dep.matures_at) <= new Date());
                        return (
                          <div key={dep.id} className={`vault-deposit-row vault-deposit-${dep.status}`}>
                            <div className="vault-deposit-left">
                              <span className="vault-deposit-amount">{fmt(dep.amount)}</span>
                              <span className="vault-deposit-rate">
                                {(dep.interest_rate * 100).toFixed(2)}% · {dep.lock_weeks}w
                              </span>
                            </div>
                            <div className="vault-deposit-right">
                              <span className="vault-deposit-payout">→ {fmt(dep.payout_amount)}</span>
                              {dep.status === "claimed" ? (
                                <span className="vault-deposit-status vault-status-paid">CLAIMED</span>
                              ) : dep.status === "cancelled" ? (
                                <span className="vault-deposit-status vault-status-cancelled">CANCELLED</span>
                              ) : matured ? (
                                <button
                                  className="vault-claim-btn"
                                  disabled={claimingId === dep.id}
                                  onClick={() => void handleVaultClaim(dep.id)}
                                >
                                  {claimingId === dep.id ? "Claiming..." : "Claim Now"}
                                </button>
                              ) : (
                                <span className="vault-deposit-status vault-status-active">
                                  {timeLeft(dep.matures_at)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            CITY VAULT TAB (Bank 2)
        ══════════════════════════════════════════════════ */}
        {tab === "city-vault" && (
          <div className="bank-panel">
            <div className="bank-section-desc">
              <Icon name="shield" size={16} className="icon-accent" />
              <div>
                <strong>City Vault</strong> — Secure dead storage inside Undercity.
                No interest. Deposits are free. Withdrawals cost <strong>0.75%</strong>.
                Cap: {fmt("10000000000")}. Money stored here is removed from the economy.
              </div>
            </div>

            {cityVaultLoading ? <Skeleton width={300} height={4} /> : cityVault && (
              <>
                <div className="bank-balance-row">
                  <div className="bank-balance-card">
                    <span className="bank-balance-label">Stored Balance</span>
                    <span className="bank-balance-value">{fmt(cityVault.balance)}</span>
                  </div>
                  <div className="bank-balance-card">
                    <span className="bank-balance-label">Capacity</span>
                    <span className="bank-balance-value">
                      {fmt(cityVault.balance)} / {fmt("10000000000")}
                    </span>
                  </div>
                </div>

                <div className="bank-section">
                  <div className="bank-action-toggle">
                    <button
                      className={`bank-toggle-btn ${cityVaultAction === "deposit" ? "active" : ""}`}
                      onClick={() => setCityVaultAction("deposit")}>
                      Deposit (Free)
                    </button>
                    <button
                      className={`bank-toggle-btn ${cityVaultAction === "withdraw" ? "active" : ""}`}
                      onClick={() => setCityVaultAction("withdraw")}>
                      Withdraw (0.75% fee)
                    </button>
                  </div>

                  <div className="bank-form-row">
                    <input className="bank-input" type="number" min={1}
                      placeholder={`Amount to ${cityVaultAction}`}
                      value={cityVaultAmount}
                      onChange={(e) => setCityVaultAmount(e.target.value)} />
                    <button className="bank-submit-btn"
                      disabled={!cityVaultAmount || cityVaultAmountNum <= 0 || cityVaultSubmitting}
                      onClick={() => setConfirmCityVault(true)}>
                      {cityVaultAction === "deposit" ? "Deposit" : "Withdraw"}
                    </button>
                  </div>

                  {cityVaultAction === "withdraw" && cityVaultAmountNum > 0 && (
                    <div className="vault-preview">
                      <span>Fee (0.75%): <strong className="bank-amount-negative">
                        -{fmt(cityVaultFee)}
                      </strong></span>
                      <span>You receive: <strong>
                        {fmt(cityVaultAmountNum - cityVaultFee)}
                      </strong></span>
                    </div>
                  )}
                </div>

                <div className="offshore-stats-grid">
                  <div className="offshore-stat">
                    <span className="offshore-stat-label">Total Deposited</span>
                    <span className="offshore-stat-value">{fmt(cityVault.total_deposited)}</span>
                  </div>
                  <div className="offshore-stat">
                    <span className="offshore-stat-label">Total Withdrawn</span>
                    <span className="offshore-stat-value">{fmt(cityVault.total_withdrawn)}</span>
                  </div>
                  <div className="offshore-stat">
                    <span className="offshore-stat-label">Fees Paid</span>
                    <span className="offshore-stat-value">{fmt(cityVault.total_fees_paid)}</span>
                  </div>
                  <div className="offshore-stat">
                    <span className="offshore-stat-label">Interest</span>
                    <span className="offshore-stat-value bank-amount-negative">None</span>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════
            OVERSEAS TAB (Banks 3-6)
        ══════════════════════════════════════════════════ */}
        {tab === "overseas" && (
          <div className="bank-panel">
            <div className="bank-section-desc">
              <Icon name="travel" size={16} className="icon-accent" />
              <div>
                <strong>Overseas Banks</strong> — 4 regional banks, 1 trillion each.
                Interest = half of Vault rates. No withdrawal fee. Free to claim.
                Global pressure: every 1T stored reduces rates for all players.
                Unlock by traveling to cities in each region.
              </div>
            </div>

            {overseasLoading ? <Skeleton width={300} height={4} /> : (
              <>
                {/* Rate reference */}
                {overseasRates.length > 0 && (
                  <div className="bank-section">
                    <h3 className="bank-section-title">Overseas Interest Rates</h3>
                    <div className="vault-rate-grid">
                      {overseasRates.map((r) => (
                        <div key={r.weeks} className="vault-rate-card" style={{ cursor: "default" }}>
                          <span className="vault-rate-label">{r.label}</span>
                          <span className="vault-rate-pct">{r.rate_pct}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overseas-banks-grid">
                  {overseasBanks.map((bank) => {
                    const acc      = overseasAccounts.find((a) => a.bank_id === bank.id);
                    const isSelected = selectedBank === bank.id;
                    const maturableDeposits = acc?.deposits?.filter(
                      (d) => d.status === "claimable" || (d.status === "active" && new Date(d.matures_at) <= new Date())
                    ) ?? [];

                    return (
                      <div key={bank.id}
                        className={`overseas-bank-card ${isSelected ? "selected" : ""}`}
                        onClick={() => setSelectedBank(isSelected ? null : bank.id)}>

                        <div className="overseas-bank-header">
                          <Icon name="bank" size={20} className="icon-accent" />
                          <span className="overseas-bank-name">{bank.name}</span>
                        </div>
                        <span className="overseas-bank-region">{bank.region_code.replace("_", " ").toUpperCase()}</span>
                        <span className="overseas-bank-balance">
                          {fmt(acc?.balance ?? "0")}
                        </span>
                        <span className="overseas-bank-cap">Cap: {fmt("1000000000000")}</span>

                        {maturableDeposits.length > 0 && (
                          <div className="overseas-claim-row" onClick={(e) => e.stopPropagation()}>
                            {maturableDeposits.map((dep) => (
                              <button key={dep.id} className="vault-claim-btn"
                                onClick={() => void handleOverseasClaim(bank.id, dep.id)}>
                                Claim {fmt(dep.payout_amount)}
                              </button>
                            ))}
                          </div>
                        )}

                        {isSelected && (
                          <div className="overseas-bank-actions" onClick={(e) => e.stopPropagation()}>
                            <h4 style={{ margin: "0 0 0.5rem", fontSize: "0.8rem", color: "var(--color-muted)" }}>
                              NEW DEPOSIT
                            </h4>
                            <div className="vault-rate-grid" style={{ marginBottom: "0.5rem" }}>
                              {overseasRates.map((r) => (
                                <button key={r.weeks}
                                  className={`vault-rate-card ${overseasWeeks === r.weeks ? "active" : ""}`}
                                  onClick={() => setOverseasWeeks(r.weeks)}>
                                  <span className="vault-rate-label">{r.label}</span>
                                  <span className="vault-rate-pct">{r.rate_pct}</span>
                                </button>
                              ))}
                            </div>
                            <div className="bank-form-row">
                              <input className="bank-input" type="number" min={1}
                                placeholder="Amount" value={overseasAmount}
                                onChange={(e) => setOverseasAmount(e.target.value)} />
                              <button className="bank-submit-btn"
                                disabled={!overseasAmount || overseasSubmitting}
                                onClick={() => setConfirmOverseas(true)}>
                                Lock
                              </button>
                            </div>
                            {overseasAmountNum > 0 && selectedOverseasRate && (
                              <div className="vault-preview" style={{ marginTop: "0.5rem" }}>
                                <span>Receive: <strong>{fmt(overseasPayout)}</strong></span>
                                <span>Gain: <strong className="bank-amount-positive">
                                  +{fmt(overseasPayout - overseasAmountNum)}
                                </strong></span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* ── CONFIRM TRANSFER ── */}
      <Modal isOpen={confirmTransfer}
        onClose={() => { if (!txSubmitting) setConfirmTransfer(false); }}
        title="Confirm Transfer" titleId="confirm-transfer">
        <div className="bank-confirm">
          <p>Send <strong>{fmt(parseInt(txAmount) || 0)}</strong> to <strong>{txUsername}</strong>?</p>
          <p className="bank-confirm-note">
            1% tax: {fmt(Math.ceil((parseInt(txAmount) || 0) * 0.01))} deducted.
          </p>
          <div className="bank-confirm-actions">
            <button className="bank-confirm-btn bank-confirm-yes"
              disabled={txSubmitting} onClick={() => void handleTransfer()}>
              {txSubmitting ? "Sending..." : "Confirm"}
            </button>
            <button className="bank-confirm-btn bank-confirm-no"
              disabled={txSubmitting} onClick={() => setConfirmTransfer(false)}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── CONFIRM VAULT DEPOSIT ── */}
      <Modal isOpen={confirmVault}
        onClose={() => { if (!vaultSubmitting) setConfirmVault(false); }}
        title="Confirm Vault Lock" titleId="confirm-vault">
        <div className="bank-confirm">
          <p>Lock <strong>{fmt(vaultAmountNum)}</strong> for <strong>{vaultWeeks} week(s)</strong>?</p>
          {selectedRate && (
            <p className="bank-confirm-note">
              You receive <strong>{fmt(projectedPayout)}</strong> at maturity.
              Rate: {selectedRate.rate_pct}. Cannot withdraw early.
            </p>
          )}
          <div className="bank-confirm-actions">
            <button className="bank-confirm-btn bank-confirm-yes"
              disabled={vaultSubmitting} onClick={() => void handleVaultDeposit()}>
              {vaultSubmitting ? "Locking..." : "Lock Funds"}
            </button>
            <button className="bank-confirm-btn bank-confirm-no"
              disabled={vaultSubmitting} onClick={() => setConfirmVault(false)}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── CONFIRM CITY VAULT ── */}
      <Modal isOpen={confirmCityVault}
        onClose={() => { if (!cityVaultSubmitting) setConfirmCityVault(false); }}
        title={cityVaultAction === "deposit" ? "Confirm Deposit" : "Confirm Withdrawal"}
        titleId="confirm-city-vault">
        <div className="bank-confirm">
          <p>
            {cityVaultAction === "deposit" ? "Store" : "Withdraw"}{" "}
            <strong>{fmt(cityVaultAmountNum)}</strong>{" "}
            {cityVaultAction === "deposit" ? "in City Vault?" : "from City Vault?"}
          </p>
          {cityVaultAction === "withdraw" && (
            <p className="bank-confirm-note">
              0.75% fee: <strong>{fmt(cityVaultFee)}</strong> deducted.
              You receive: <strong>{fmt(cityVaultAmountNum - cityVaultFee)}</strong>.
            </p>
          )}
          <div className="bank-confirm-actions">
            <button className="bank-confirm-btn bank-confirm-yes"
              disabled={cityVaultSubmitting} onClick={() => void handleCityVault()}>
              {cityVaultSubmitting ? "Processing..." : "Confirm"}
            </button>
            <button className="bank-confirm-btn bank-confirm-no"
              disabled={cityVaultSubmitting} onClick={() => setConfirmCityVault(false)}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── CONFIRM OVERSEAS DEPOSIT ── */}
      <Modal isOpen={confirmOverseas}
        onClose={() => { if (!overseasSubmitting) setConfirmOverseas(false); }}
        title="Confirm Overseas Deposit" titleId="confirm-overseas">
        <div className="bank-confirm">
          <p>
            Lock <strong>{fmt(overseasAmountNum)}</strong> for{" "}
            <strong>{overseasWeeks} week(s)</strong>?
          </p>
          {selectedOverseasRate && (
            <p className="bank-confirm-note">
              You receive <strong>{fmt(overseasPayout)}</strong> at maturity.
              Rate: {selectedOverseasRate.rate_pct}. Claim manually when ready.
            </p>
          )}
          <div className="bank-confirm-actions">
            <button className="bank-confirm-btn bank-confirm-yes"
              disabled={overseasSubmitting} onClick={() => void handleOverseasDeposit()}>
              {overseasSubmitting ? "Locking..." : "Lock Funds"}
            </button>
            <button className="bank-confirm-btn bank-confirm-no"
              disabled={overseasSubmitting} onClick={() => setConfirmOverseas(false)}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>

    </Shell>
  );
}
