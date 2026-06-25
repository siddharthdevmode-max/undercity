/**
 * bank.ts — Frontend API service
 *
 * Bank 1 — The Vault:     Lock → exponential interest → manual claim
 * Bank 2 — City Vault:    Dead storage, 0.75% withdrawal fee, no interest
 * Banks 3-6 — Overseas:   Half-rate vault, no withdrawal fee, manual claim, economic pressure
 */
import { apiCall } from "./api";

export interface WalletBalance {
  money:  string;
  points: number;
}

export interface BankTransaction {
  id:             number;
  user_id:        number;
  type:           string;
  amount:         string;
  balance_before: string;
  balance_after:  string;
  description:    string | null;
  created_at:     string;
}

export interface VaultRateInfo {
  weeks:    number;
  rate:     number;
  rate_pct: string;
  label:    string;
}

export interface VaultDeposit {
  id:            number;
  amount:        string;
  interest_rate: number;
  lock_weeks:    number;
  payout_amount: string;
  deposited_at:  string;
  matures_at:    string;
  claimed_at:    string | null;
  status:        "active" | "claimable" | "claimed" | "cancelled";
}

export interface CityVaultAccount {
  id:              number;
  balance:         string;
  balance_cap:     string;
  total_deposited: string;
  total_withdrawn: string;
  total_fees_paid: string;
}

export interface OverseasBank {
  id:                   number;
  name:                 string;
  region_code:          string;
  rate_reduction_steps: number;
  total_locked?:        string;
}

export interface OverseasDeposit {
  id:            number;
  amount:        string;
  interest_rate: number;
  lock_weeks:    number;
  payout_amount: string;
  matures_at:    string;
  claimed_at?:   string | null;
  status:        "active" | "claimable" | "claimed" | "cancelled";
}

export interface OverseasAccount {
  bank_id:   number;
  balance:   string;
  bank_name: string;
  region:    string;
  deposits:  OverseasDeposit[];
}

export const bankAPI = {
  // Wallet
  getWallet: () =>
    apiCall<{
      wallet:  WalletBalance;
      history: { data: BankTransaction[]; total: number };
    }>("/bank/wallet"),

  transfer: (username: string, amount: number) =>
    apiCall<{
      message:   string;
      sender:    WalletBalance;
      recipient: { username: string; money: string };
      taxPaid:   number;
    }>("/bank/transfer", {
      method: "POST",
      body:   JSON.stringify({ username, amount }),
    }),

  // Bank 1 — The Vault
  getVault: () =>
    apiCall<{
      deposits: VaultDeposit[];
      caps:     { max_balance: string };
      rates:    VaultRateInfo[];
    }>("/bank/vault"),

  vaultDeposit: (amount: number, lockWeeks: number) =>
    apiCall<{ message: string; deposit: VaultDeposit; walletMoney: string }>(
      "/bank/vault/deposit",
      { method: "POST", body: JSON.stringify({ amount, lockWeeks }) }
    ),

  vaultClaim: (depositId: number) =>
    apiCall<{ message: string; payout: string; walletMoney: string }>(
      `/bank/vault/claim/${depositId}`,
      { method: "POST" }
    ),

  // Bank 2 — City Vault
  getCityVault: () =>
    apiCall<{ account: CityVaultAccount }>("/bank/city-vault"),

  cityVaultDeposit: (amount: number) =>
    apiCall<{ message: string; balance: string; walletMoney: string }>(
      "/bank/city-vault/deposit",
      { method: "POST", body: JSON.stringify({ amount }) }
    ),

  cityVaultWithdraw: (amount: number) =>
    apiCall<{ message: string; balance: string; walletMoney: string; feePaid: string }>(
      "/bank/city-vault/withdraw",
      { method: "POST", body: JSON.stringify({ amount }) }
    ),

  // Banks 3-6 — Overseas
  getOverseas: () =>
    apiCall<{
      banks:    OverseasBank[];
      accounts: OverseasAccount[];
      rates:    VaultRateInfo[];
      note:     string;
    }>("/bank/overseas"),

  overseasDeposit: (bankId: number, amount: number, lockWeeks: number) =>
    apiCall<{ message: string; walletMoney: string }>(
      `/bank/overseas/${bankId}/deposit`,
      { method: "POST", body: JSON.stringify({ amount, lockWeeks }) }
    ),

  overseasClaim: (bankId: number, depositId: number) =>
    apiCall<{ message: string; payout: string; walletMoney: string }>(
      `/bank/overseas/${bankId}/claim/${depositId}`,
      { method: "POST" }
    ),
};
