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

export function incrementCounter(name: string, help: string, labels: Record<string, string> = {}): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  const existing = counters.get(key);
  if (existing) {
    const count = parseInt(existing.labels["_count"] ?? "0", 10);
    existing.labels["_count"] = String(count + 1);
  } else {
    counters.set(key, { name, help, labels: { ...labels, _count: "1" } });
  }
}

export function observeHistogram(name: string, help: string, value: number, buckets: number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10], labels: Record<string, string> = {}): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  let h = histograms.get(key);
  if (!h) {
    h = { name, help, buckets, values: buckets.map((le) => ({ le, count: 0 })), totalCount: 0, totalSum: 0, labels };
    histograms.set(key, h);
  }
  h.totalCount++;
  h.totalSum += value;
  for (const v of h.values) {
    if (value <= v.le) v.count++;
  }
}

export function setGauge(name: string, help: string, value: number, labels: Record<string, string> = {}): void {
  const key = `${name}:${JSON.stringify(labels)}`;
  gauges.set(key, { name, help, value, labels });
}

export function getMetrics(): string {
  const lines: string[] = [];

  for (const c of counters.values()) {
    const count = parseInt(c.labels["_count"] ?? "0", 10);
    const labelStr = Object.entries(c.labels)
      .filter(([k]) => k !== "_count")
      .map(([k, v]) => `${k}="${v}"`)
      .join(",");
    lines.push(`# HELP ${c.name} ${c.help}`);
    lines.push(`# TYPE ${c.name} counter`);
    lines.push(`${c.name}{${labelStr}} ${count}`);
  }

  for (const g of gauges.values()) {
    const labelStr = Object.entries(g.labels)
      .map(([k, v]) => `${k}="${v}"`)
      .join(",");
    lines.push(`# HELP ${g.name} ${g.help}`);
    lines.push(`# TYPE ${g.name} gauge`);
    lines.push(`${g.name}{${labelStr}} ${g.value}`);
  }

  for (const h of histograms.values()) {
    const labelStr = Object.entries(h.labels)
      .map(([k, v]) => `${k}="${v}"`)
      .join(",");
    lines.push(`# HELP ${h.name} ${h.help}`);
    lines.push(`# TYPE ${h.name} histogram`);
    for (const v of h.values) {
      const le = v.le === Infinity ? "+Inf" : v.le;
      lines.push(`${h.name}_bucket{${labelStr},le="${le}"} ${v.count}`);
    }
    lines.push(`${h.name}_count{${labelStr}} ${h.totalCount}`);
    lines.push(`${h.name}_sum{${labelStr}} ${h.totalSum.toFixed(3)}`);
  }

  return lines.join("\n") + "\n";
}

export function trackRequest(method: string, path: string, statusCode: number, durationMs: number): void {
  incrementCounter("http_requests_total", "Total HTTP requests", { method, path, status: String(statusCode) });
  observeHistogram("http_request_duration_ms", "HTTP request duration in ms", durationMs, [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000], { method, path });
}
