import { runIntegrityCheck, encodeIntegrityReport, markPageLoad } from "../utils/integrityCheck";

markPageLoad();

let cachedVisitorId:       string | null = null;
let cachedIntegrityHeader: string | null = null;
let fpPromise: Promise<{ get: () => Promise<{ visitorId: string }> } | null> | null = null;

function getAgent() {
  if (!fpPromise) {
    fpPromise = import("@fingerprintjs/fingerprintjs")
      .then((mod) => mod.default.load())
      .catch(() => null);
  }
  return fpPromise;
}

export async function getVisitorId(): Promise<string> {
  if (cachedVisitorId) return cachedVisitorId;

  try {
    const agent  = await getAgent();
    if (!agent) throw new Error("FingerprintJS agent not available");
    const result = await agent.get();
    cachedVisitorId = result.visitorId;
    return cachedVisitorId;
  } catch {
    cachedVisitorId = `fallback-${Math.random().toString(36).substring(2)}`;
    return cachedVisitorId;
  }
}

export function getIntegrityHeader(): string {
  if (cachedIntegrityHeader) return cachedIntegrityHeader;

  const report = runIntegrityCheck();
  cachedIntegrityHeader = encodeIntegrityReport(report);
  return cachedIntegrityHeader;
}

export async function getUACHeaders(): Promise<Record<string, string>> {
  const [visitorId] = await Promise.all([getVisitorId()]);

  return {
    "x-fp-visitor": visitorId,
    "x-integrity":  getIntegrityHeader(),
  };
}

export function clearFingerprintCache() {
  cachedVisitorId       = null;
  cachedIntegrityHeader = null;
}
