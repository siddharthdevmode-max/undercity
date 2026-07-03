interface Counter {
  name: string;
  help: string;
  labels: Record<string, string>;
}

interface Gauge {
  name: string;
  help: string;
  value: number;
  labels: Record<string, string>;
}

interface HistogramBucket {
  le: number;
  count: number;
}

interface Histogram {
  name: string;
  help: string;
  buckets: number[];
  values: HistogramBucket[];
  totalCount: number;
  totalSum: number;
  labels: Record<string, string>;
}

const counters: Map<string, Counter> = new Map();
const gauges: Map<string, Gauge> = new Map();
const histograms: Map<string, Histogram> = new Map();

function formatLabels(labels: Record<string, string>, extra: Record<string, string> = {}): string {
  const merged = { ...labels, ...extra };
  const entries = Object.entries(merged);

  if (entries.length === 0) return "";

  return "{" + entries.map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`).join(",") + "}";
}

function pushHeader(
  lines: string[],
  emitted: Set<string>,
  type: "counter" | "gauge" | "histogram",
  name: string,
  help: string,
): void {
  const key = `${type}:${name}`;
  if (emitted.has(key)) return;
  emitted.add(key);
  lines.push(`# HELP ${name} ${help}`);
  lines.push(`# TYPE ${name} ${type}`);
}

export function incrementCounter(
  name: string,
  help: string,
  labels: Record<string, string> = {},
): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  const existing = counters.get(key);

  if (existing) {
    const count = parseInt(existing.labels["_count"] ?? "0", 10);
    existing.labels["_count"] = String(count + 1);
  } else {
    counters.set(key, {
      name,
      help,
      labels: { ...labels, _count: "1" },
    });
  }
}

export function observeHistogram(
  name: string,
  help: string,
  value: number,
  buckets: number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  labels: Record<string, string> = {},
): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  let h = histograms.get(key);

  if (!h) {
    h = {
      name,
      help,
      buckets,
      values: buckets.map((le) => ({ le, count: 0 })),
      totalCount: 0,
      totalSum: 0,
      labels,
    };
    histograms.set(key, h);
  }

  h.totalCount++;
  h.totalSum += value;

  for (const v of h.values) {
    if (value <= v.le) v.count++;
  }
}

export function setGauge(
  name: string,
  help: string,
  value: number,
  labels: Record<string, string> = {},
): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  gauges.set(key, { name, help, value, labels });
}

export function getMetrics(): string {
  const lines: string[] = [];
  const emitted = new Set<string>();

  // Counters
  for (const c of counters.values()) {
    pushHeader(lines, emitted, "counter", c.name, c.help);

    const count = parseInt(c.labels["_count"] ?? "0", 10);
    const sampleLabels = { ...c.labels };
    delete sampleLabels["_count"];

    lines.push(`${c.name}${formatLabels(sampleLabels)} ${count}`);
  }

  // Gauges
  for (const g of gauges.values()) {
    pushHeader(lines, emitted, "gauge", g.name, g.help);
    lines.push(`${g.name}${formatLabels(g.labels)} ${g.value}`);
  }

  // Histograms
  for (const h of histograms.values()) {
    pushHeader(lines, emitted, "histogram", h.name, h.help);

    for (const v of h.values) {
      lines.push(`${h.name}_bucket${formatLabels(h.labels, { le: String(v.le) })} ${v.count}`);
    }

    // Required +Inf bucket
    lines.push(`${h.name}_bucket${formatLabels(h.labels, { le: "+Inf" })} ${h.totalCount}`);
    lines.push(`${h.name}_count${formatLabels(h.labels)} ${h.totalCount}`);
    lines.push(`${h.name}_sum${formatLabels(h.labels)} ${h.totalSum.toFixed(3)}`);
  }

  return lines.length > 0 ? lines.join("\n") + "\n" : "";
}

export function trackRequest(
  method: string,
  path: string,
  statusCode: number,
  durationMs: number,
): void {
  incrementCounter("http_requests_total", "Total HTTP requests", {
    method,
    path,
    status: String(statusCode),
  });

  observeHistogram(
    "http_request_duration_ms",
    "HTTP request duration in ms",
    durationMs,
    [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
    { method, path },
  );
}
