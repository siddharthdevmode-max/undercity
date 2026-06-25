
export interface IntegrityReport {
  passed:   boolean;
  flags:    string[];
  score:    number; // 0 = clean, 100 = definitely cheating
}

function checkDevTools(): boolean {
  const widthThreshold  = window.outerWidth  - window.innerWidth  > 160;
  const heightThreshold = window.outerHeight - window.innerHeight > 160;

  const hasFirebug =
    typeof (window as unknown as Record<string, unknown>).console === "object" &&
    !!(window as unknown as Record<string, unknown>).console;

  return (widthThreshold || heightThreshold) && hasFirebug;
}

function checkConsoleTampered(): boolean {
  try {
    const consoleStr = Function.prototype.toString.call(console.log);
    return !consoleStr.includes("native code");
  } catch {
    return true; // If we can't check, assume tampered
  }
}

function checkAutomation(): boolean {
  const win = window as unknown as Record<string, unknown>;

  const automationFlags = [
    "_selenium",
    "__selenium_unwrapped",
    "__webdriver_evaluate",
    "__selenium_evaluate",
    "__webdriver_script_func",
    "__webdriver_script_fn",
    "__$webdriverAsyncExecutor",
    "__lastWatirAlert",
    "__lastWatirConfirm",
    "__lastWatirPrompt",
    "_Selenium_IDE_Recorder",
    "_selenium_metro",
    "callSelenium",
    "__webdriver_unwrapped",
    "__nightmarejs",
    "nightmare",
    "callPhantom",
    "_phantom",
    "__phantom",
    "phantom",
    "domAutomation",
    "domAutomationController",
    "__puppeteer_evaluation_script__",
    "cdc_adoQpoasnfa76pfcZLmcfl_Array",
    "cdc_adoQpoasnfa76pfcZLmcfl_Promise",
    "cdc_adoQpoasnfa76pfcZLmcfl_Symbol",
  ];

  return automationFlags.some(
    (flag) => win[flag] !== undefined
  );
}

function checkWebDriver(): boolean {
  return navigator.webdriver === true;
}

let pageLoadTime = 0;

export function markPageLoad(): void {
  pageLoadTime = Date.now();
}

function checkTimeConsistency(): boolean {
  if (pageLoadTime === 0) return false;
  const elapsed = Date.now() - pageLoadTime;
  return elapsed < 500;
}

function checkUserAgentConsistency(): boolean {
  const ua = navigator.userAgent.toLowerCase();

  if (ua.includes("headless"))          return true;
  if (ua.includes("phantomjs"))         return true;

  if (ua.includes("selenium"))          return true;
  if (ua.includes("webdriver"))         return true;

  return false;
}

export function runIntegrityCheck(): IntegrityReport {
  const flags: string[] = [];

  try {
    if (checkWebDriver())           flags.push("WEBDRIVER_DETECTED");
    if (checkAutomation())          flags.push("AUTOMATION_DETECTED");
    if (checkConsoleTampered())     flags.push("CONSOLE_TAMPERED");
    if (checkUserAgentConsistency()) flags.push("SUSPICIOUS_USER_AGENT");
    if (checkTimeConsistency())     flags.push("SUSPICIOUS_TIMING");
    if (checkDevTools())            flags.push("DEVTOOLS_OPEN");
  } catch {
    flags.push("CHECK_ERROR");
  }

  const WEIGHTS: Record<string, number> = {
    WEBDRIVER_DETECTED:    80,
    AUTOMATION_DETECTED:   80,
    CONSOLE_TAMPERED:       0, // disabled — false positive in production builds
    SUSPICIOUS_USER_AGENT: 60,
    SUSPICIOUS_TIMING:     20,
    DEVTOOLS_OPEN:         10, // low weight — common false positive
    CHECK_ERROR:           30,
  };

  const score = Math.min(
    100,
    flags.reduce((total, flag) => total + (WEIGHTS[flag] ?? 10), 0)
  );

  return {
    passed: score < 60,
    flags,
    score,
  };
}

export function encodeIntegrityReport(report: IntegrityReport): string {
  return btoa(
    JSON.stringify({
      p: report.passed ? 1 : 0,
      f: report.flags,
      s: report.score,
    })
  );
}
