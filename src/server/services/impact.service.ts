import type { FormFieldDef, FormSchemaJson } from '../../db/schema.ts';

export type ImpactIconKey =
  | 'users'
  | 'currency'
  | 'sprout'
  | 'wheat'
  | 'percent'
  | 'heart'
  | 'map'
  | 'check'
  | 'layers'
  | 'activity';

export interface DynamicKpiCard {
  key: string;
  label: string;
  value: number;
  formattedValue: string;
  subtitle: string;
  aggregation: 'sum' | 'avg' | 'count_true' | 'distinct' | 'count';
  unit: string | null;
  icon: ImpactIconKey;
  colorTone: 'emerald' | 'amber' | 'teal' | 'sky' | 'indigo' | 'rose';
}

export interface DynamicMetricOption {
  key: string;
  label: string;
  aggregation: 'sum' | 'avg' | 'count';
  isCurrency: boolean;
  isPercent: boolean;
  unit: string | null;
}

export interface DynamicBreakdownRow {
  category: string;
  entries: number;
  metrics: Record<string, number>;
}

export interface DynamicBreakdownDimension {
  fieldKey: string;
  fieldLabel: string;
  distinctCount: number;
  rows: DynamicBreakdownRow[];
}

export interface FormImpactCardSummary {
  formId: string;
  formName: string;
  projectId: string;
  projectName: string;
  entries: number;
  verifiedPct: number;
  highlights: Array<{ label: string; formattedValue: string }>;
}

export interface DynamicImpactPayload {
  scopeLabel: string;
  totalRecords: number;
  kpiCards: DynamicKpiCard[];
  metricOptions: DynamicMetricOption[];
  breakdowns: DynamicBreakdownDimension[];
  formSummaries: FormImpactCardSummary[];
}

export interface FormLike {
  id: string;
  projectId: string;
  name: string;
  schemaJson: FormSchemaJson | null;
}

export interface SubmissionLike {
  id: string;
  projectId: string;
  formId: string;
  payloadJson: Record<string, unknown> | null;
  status: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
}

function toNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/[₹$,%\s]/g, '');
    if (cleaned === '') return null;
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function toBool(val: unknown): boolean | null {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (['true', 'yes', '1', 'confirmed', 'completed', 'done'].includes(low)) return true;
    if (['false', 'no', '0', 'pending'].includes(low)) return false;
  }
  return null;
}

function humanizeKey(key: string): string {
  return key
    .replace(/_pct$/i, ' (%)')
    .replace(/_inr$/i, ' (₹)')
    .replace(/_mt$/i, ' (MT)')
    .replace(/_kg$/i, ' (kg)')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function isCurrencyField(key: string, label: string): boolean {
  const hay = `${key} ${label}`.toLowerCase();
  return /(inr|rupee|revenue|income|earning|salary|cost|budget|grant|fund|price|value_rs|₹|\brs\b)/.test(hay);
}

function isPercentField(key: string, label: string): boolean {
  const hay = `${key} ${label}`.toLowerCase();
  return /(pct|percent|%|rate|survival|adherence|coverage|ratio)/.test(hay);
}

function isAverageField(key: string, label: string): boolean {
  if (isPercentField(key, label)) return true;
  const hay = `${key} ${label}`.toLowerCase();
  return /(age|hemoglobin|hb\b|bmi|score|rating|height|weight|temp|ph\b|moisture|depth|avg|average|mean)/.test(hay);
}

function detectUnit(key: string, label: string): string | null {
  if (isCurrencyField(key, label)) return '₹';
  if (isPercentField(key, label)) return '%';
  const hay = `${key} ${label}`.toLowerCase();
  if (/(\bmt\b|metric ton|tonnes|tons)/.test(hay)) return 'MT';
  if (/(\bkg\b|kilogram)/.test(hay)) return 'kg';
  if (/(quintal)/.test(hay)) return 'qtl';
  if (/(hectare|\bha\b)/.test(hay)) return 'ha';
  if (/(acre)/.test(hay)) return 'acres';
  if (/(liter|litre|\bltr\b)/.test(hay)) return 'L';
  if (/(g\/dl|hemoglobin|\bhb\b)/.test(hay)) return 'g/dL';
  if (/(\bcm\b)/.test(hay)) return 'cm';
  return null;
}

function detectIcon(key: string, label: string, kind: 'number' | 'boolean' | 'category'): ImpactIconKey {
  const hay = `${key} ${label}`.toLowerCase();
  if (isCurrencyField(key, label)) return 'currency';
  if (isPercentField(key, label)) return 'percent';
  if (/(farmer|household|beneficiar|patient|mother|child|student|member|people|women|family|participant)/.test(hay)) {
    return 'users';
  }
  if (/(sapling|seedling|tree|plant|mangrove|species|forest|nursery)/.test(hay)) return 'sprout';
  if (/(crop|harvest|yield|production|grain|millet|wheat|pulse|produce|acre|hectare|land)/.test(hay)) return 'wheat';
  if (/(health|hemoglobin|vaccine|immuniz|maternal|anc|clinic|nutrition|medical|weight)/.test(hay)) return 'heart';
  if (/(village|block|district|zone|creek|cluster|region|location|ward|site|plot)/.test(hay)) return 'map';
  if (kind === 'boolean') return 'check';
  if (kind === 'category') return 'layers';
  return 'activity';
}

function formatCompactInr(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(2)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function formatMetricValue(val: number, opts: { isCurrency: boolean; isPercent: boolean; unit: string | null }): string {
  if (opts.isCurrency) return formatCompactInr(val);
  if (opts.isPercent) return `${Number(val.toFixed(1))}%`;
  const rounded = Math.abs(val) >= 100 ? Math.round(val) : Number(val.toFixed(1));
  const formatted = rounded.toLocaleString('en-IN');
  return opts.unit ? `${formatted} ${opts.unit}` : formatted;
}

const COLOR_TONES: Array<DynamicKpiCard['colorTone']> = [
  'emerald',
  'amber',
  'teal',
  'sky',
  'indigo',
  'rose',
];

interface DiscoveredField {
  key: string;
  label: string;
  schemaType: FormFieldDef['type'] | 'inferred';
  numericValues: number[];
  booleanValues: boolean[];
  stringValues: string[];
}

const IGNORED_META_KEYS = new Set([
  'id',
  'notes',
  'remarks',
  'comment',
  'comments',
  'description',
  'photo',
  'signature',
  'gps',
  'gps_lat',
  'gps_lng',
  'timestamp',
  'date',
  'created_at',
  'collector_notes',
]);

function discoverFields(rows: SubmissionLike[], relevantForms: FormLike[]): DiscoveredField[] {
  const fieldMap = new Map<string, DiscoveredField>();

  // 1. Register schema fields first so exact labels & field ordering are preserved
  for (const form of relevantForms) {
    const schemaFields = form.schemaJson?.fields || [];
    for (const f of schemaFields) {
      if (['photo', 'signature', 'gps', 'textarea', 'date'].includes(f.type)) continue;
      if (!fieldMap.has(f.key)) {
        fieldMap.set(f.key, {
          key: f.key,
          label: f.label || humanizeKey(f.key),
          schemaType: f.type,
          numericValues: [],
          booleanValues: [],
          stringValues: [],
        });
      }
    }
  }

  // 2. Scan real submission payloadJson values
  for (const row of rows) {
    const payload = row.payloadJson || {};
    for (const [rawKey, rawVal] of Object.entries(payload)) {
      if (rawVal === null || rawVal === undefined || rawVal === '') continue;
      if (IGNORED_META_KEYS.has(rawKey.toLowerCase())) continue;
      if (typeof rawVal === 'object') continue;

      let entry = fieldMap.get(rawKey);
      if (!entry) {
        // Ignore long free-text or URL strings when inferring extra columns
        if (typeof rawVal === 'string' && (rawVal.length > 60 || rawVal.startsWith('http') || rawVal.startsWith('data:'))) {
          continue;
        }
        entry = {
          key: rawKey,
          label: humanizeKey(rawKey),
          schemaType: 'inferred',
          numericValues: [],
          booleanValues: [],
          stringValues: [],
        };
        fieldMap.set(rawKey, entry);
      }

      if (entry.schemaType === 'checkbox' || typeof rawVal === 'boolean') {
        const b = toBool(rawVal);
        if (b !== null) entry.booleanValues.push(b);
        continue;
      }

      if (entry.schemaType === 'number') {
        const n = toNumber(rawVal);
        if (n !== null) entry.numericValues.push(n);
        continue;
      }

      if (entry.schemaType === 'select' || entry.schemaType === 'text') {
        const s = String(rawVal).trim();
        if (s) entry.stringValues.push(s);
        continue;
      }

      // Inferred column (e.g., from CSV/Excel import)
      const maybeBool = toBool(rawVal);
      if (maybeBool !== null && typeof rawVal !== 'number' && !/^\d+$/.test(String(rawVal).trim())) {
        entry.booleanValues.push(maybeBool);
      } else {
        const maybeNum = toNumber(rawVal);
        if (maybeNum !== null) {
          entry.numericValues.push(maybeNum);
        } else {
          const s = String(rawVal).trim();
          if (s && s.length <= 60) entry.stringValues.push(s);
        }
      }
    }
  }

  return Array.from(fieldMap.values()).filter(
    (f) => f.numericValues.length > 0 || f.booleanValues.length > 0 || f.stringValues.length > 0
  );
}

function buildCompactHighlights(rows: SubmissionLike[], form: FormLike): Array<{ label: string; formattedValue: string }> {
  const fields = discoverFields(rows, [form]);
  const highlights: Array<{ label: string; formattedValue: string }> = [];

  // Prioritize numeric fields, then boolean, then categorical distinct counts
  const numericFields = fields.filter((f) => f.numericValues.length > 0);
  const booleanFields = fields.filter((f) => f.booleanValues.length > 0 && f.numericValues.length === 0);
  const categoryFields = fields.filter(
    (f) => f.stringValues.length > 0 && f.numericValues.length === 0 && f.booleanValues.length === 0
  );

  for (const f of numericFields.slice(0, 2)) {
    const isAvg = isAverageField(f.key, f.label);
    const sum = f.numericValues.reduce((a, b) => a + b, 0);
    const val = isAvg ? sum / f.numericValues.length : sum;
    highlights.push({
      label: isAvg ? `Avg ${f.label}` : f.label,
      formattedValue: formatMetricValue(val, {
        isCurrency: isCurrencyField(f.key, f.label),
        isPercent: isPercentField(f.key, f.label),
        unit: detectUnit(f.key, f.label),
      }),
    });
  }

  for (const f of booleanFields) {
    if (highlights.length >= 3) break;
    const yesCount = f.booleanValues.filter(Boolean).length;
    const pct = Math.round((yesCount / f.booleanValues.length) * 100);
    highlights.push({
      label: f.label,
      formattedValue: `${yesCount} (${pct}%)`,
    });
  }

  for (const f of categoryFields) {
    if (highlights.length >= 3) break;
    const distinct = new Set(f.stringValues).size;
    if (distinct >= 1 && distinct <= 100) {
      highlights.push({
        label: f.label,
        formattedValue: `${distinct} unique`,
      });
    }
  }

  return highlights;
}

/**
 * Computes 100% form- and project-driven Impact KPIs and Breakdown Charts strictly from
 * real PostgreSQL form schemas and submission payloads. Zero hardcoded/fake field extrapolation.
 */
export function computeDynamicFormImpact(params: {
  rows: SubmissionLike[];
  forms: FormLike[];
  projectMap: Map<string, string>;
  scopeLabel: string;
}): DynamicImpactPayload {
  const { rows, forms, projectMap, scopeLabel } = params;

  const activeFormIds = new Set(rows.map((r) => r.formId));
  const relevantForms = forms.filter((f) => activeFormIds.has(f.id) || forms.length === 1);
  const discovered = discoverFields(rows, relevantForms.length > 0 ? relevantForms : forms);

  const numericFields = discovered.filter((f) => f.numericValues.length > 0);
  const booleanFields = discovered.filter((f) => f.booleanValues.length > 0 && f.numericValues.length === 0);
  const categoryFields = discovered.filter((f) => {
    if (f.stringValues.length === 0 || f.numericValues.length > 0 || f.booleanValues.length > 0) return false;
    const uniqueCount = new Set(f.stringValues).size;
    return uniqueCount >= 1 && uniqueCount <= 40;
  });

  // 1. Build dynamic KPI cards purely from form data
  const kpiCards: DynamicKpiCard[] = [];

  // 1a. Numeric Sum fields first (e.g. Saplings Planted, Seedlings, Farmers, Revenue, Production)
  const sumNumeric = numericFields.filter((f) => !isAverageField(f.key, f.label));
  const avgNumeric = numericFields.filter((f) => isAverageField(f.key, f.label));

  for (const f of sumNumeric) {
    const sum = f.numericValues.reduce((acc, v) => acc + v, 0);
    const avg = sum / f.numericValues.length;
    const isCurrency = isCurrencyField(f.key, f.label);
    const isPercent = isPercentField(f.key, f.label);
    const unit = detectUnit(f.key, f.label);
    const tone = COLOR_TONES[kpiCards.length % COLOR_TONES.length];

    kpiCards.push({
      key: f.key,
      label: `Total ${f.label}`,
      value: Number(sum.toFixed(2)),
      formattedValue: formatMetricValue(sum, { isCurrency, isPercent, unit }),
      subtitle: `Avg ${formatMetricValue(avg, { isCurrency, isPercent, unit })} across ${f.numericValues.length} entries`,
      aggregation: 'sum',
      unit,
      icon: detectIcon(f.key, f.label, 'number'),
      colorTone: tone,
    });
  }

  // 1b. Numeric Average / Rate fields (e.g. Survival Rate %, Hemoglobin, Mother Age)
  for (const f of avgNumeric) {
    const sum = f.numericValues.reduce((acc, v) => acc + v, 0);
    const avg = sum / f.numericValues.length;
    const min = Math.min(...f.numericValues);
    const max = Math.max(...f.numericValues);
    const isCurrency = isCurrencyField(f.key, f.label);
    const isPercent = isPercentField(f.key, f.label);
    const unit = detectUnit(f.key, f.label);
    const tone = COLOR_TONES[kpiCards.length % COLOR_TONES.length];

    kpiCards.push({
      key: f.key,
      label: `Avg ${f.label}`,
      value: Number(avg.toFixed(2)),
      formattedValue: formatMetricValue(avg, { isCurrency, isPercent, unit }),
      subtitle: `Range ${formatMetricValue(min, { isCurrency, isPercent, unit })} – ${formatMetricValue(max, { isCurrency, isPercent, unit })}`,
      aggregation: 'avg',
      unit,
      icon: detectIcon(f.key, f.label, 'number'),
      colorTone: tone,
    });
  }

  // 1c. Boolean / Checkbox fields (e.g. Immunized, Training Completed, Soil Tested)
  for (const f of booleanFields) {
    const yesCount = f.booleanValues.filter(Boolean).length;
    const pct = Math.round((yesCount / f.booleanValues.length) * 100);
    const tone = COLOR_TONES[kpiCards.length % COLOR_TONES.length];

    kpiCards.push({
      key: f.key,
      label: f.label,
      value: yesCount,
      formattedValue: `${yesCount.toLocaleString('en-IN')}`,
      subtitle: `${pct}% confirmed (${yesCount} of ${f.booleanValues.length} records)`,
      aggregation: 'count_true',
      unit: null,
      icon: detectIcon(f.key, f.label, 'boolean'),
      colorTone: tone,
    });
  }

  // 1d. Distinct Category Counts (e.g. Species, Villages, Crops, Creek Zones)
  // Prefer select fields first, then low-cardinality text fields
  const sortedCategories = [...categoryFields].sort((a, b) => {
    const aSel = a.schemaType === 'select' ? 0 : 1;
    const bSel = b.schemaType === 'select' ? 0 : 1;
    if (aSel !== bSel) return aSel - bSel;
    return b.stringValues.length - a.stringValues.length;
  });

  for (const f of sortedCategories) {
    if (kpiCards.length >= 6) break;
    const uniqueValues = Array.from(new Set(f.stringValues));
    const tone = COLOR_TONES[kpiCards.length % COLOR_TONES.length];
    const samplePreview = uniqueValues.slice(0, 3).join(', ');
    kpiCards.push({
      key: f.key,
      label: `${f.label} Covered`,
      value: uniqueValues.length,
      formattedValue: uniqueValues.length.toLocaleString('en-IN'),
      subtitle: uniqueValues.length > 3 ? `${samplePreview} +${uniqueValues.length - 3} more` : samplePreview,
      aggregation: 'distinct',
      unit: null,
      icon: detectIcon(f.key, f.label, 'category'),
      colorTone: tone,
    });
  }

  // Guarantee at least 1 real record card if a form has zero submissions yet or only text/photo fields
  if (kpiCards.length === 0) {
    const verified = rows.filter((r) => r.status === 'verified').length;
    kpiCards.push({
      key: '__entries',
      label: 'Total Submissions',
      value: rows.length,
      formattedValue: rows.length.toLocaleString('en-IN'),
      subtitle: rows.length ? `${verified} verified records` : 'No submissions recorded yet',
      aggregation: 'count',
      unit: null,
      icon: 'activity',
      colorTone: 'emerald',
    });
  }

  // Cap primary KPI cards to 6 clean widgets so layout stays uncluttered
  const finalKpiCards = kpiCards.slice(0, 6);

  // 2. Build dynamic metric options for the interactive Breakdown Bar Chart
  const metricOptions: DynamicMetricOption[] = [];
  for (const f of [...sumNumeric, ...avgNumeric]) {
    const isAvg = isAverageField(f.key, f.label);
    metricOptions.push({
      key: f.key,
      label: isAvg ? `Avg ${f.label}` : f.label,
      aggregation: isAvg ? 'avg' : 'sum',
      isCurrency: isCurrencyField(f.key, f.label),
      isPercent: isPercentField(f.key, f.label),
      unit: detectUnit(f.key, f.label),
    });
  }
  metricOptions.push({
    key: '__entries',
    label: 'Submissions',
    aggregation: 'count',
    isCurrency: false,
    isPercent: false,
    unit: null,
  });

  // 3. Build dynamic Breakdown Dimensions (one per categorical field in the active form(s))
  const breakdowns: DynamicBreakdownDimension[] = [];

  for (const catField of sortedCategories.slice(0, 5)) {
    const groupAcc = new Map<
      string,
      {
        entries: number;
        sums: Record<string, number>;
        counts: Record<string, number>;
      }
    >();

    for (const row of rows) {
      const payload = row.payloadJson || {};
      const rawCat = payload[catField.key];
      if (rawCat === null || rawCat === undefined || String(rawCat).trim() === '') continue;
      const catValue = String(rawCat).trim();

      let bucket = groupAcc.get(catValue);
      if (!bucket) {
        bucket = { entries: 0, sums: {}, counts: {} };
        groupAcc.set(catValue, bucket);
      }
      bucket.entries += 1;

      for (const m of metricOptions) {
        if (m.key === '__entries') continue;
        const n = toNumber(payload[m.key]);
        if (n !== null) {
          bucket.sums[m.key] = (bucket.sums[m.key] || 0) + n;
          bucket.counts[m.key] = (bucket.counts[m.key] || 0) + 1;
        }
      }
    }

    const breakdownRows: DynamicBreakdownRow[] = Array.from(groupAcc.entries())
      .map(([category, acc]) => {
        const metrics: Record<string, number> = { __entries: acc.entries };
        for (const m of metricOptions) {
          if (m.key === '__entries') continue;
          const cnt = acc.counts[m.key] || 0;
          const sum = acc.sums[m.key] || 0;
          metrics[m.key] =
            m.aggregation === 'avg' ? (cnt > 0 ? Number((sum / cnt).toFixed(2)) : 0) : Number(sum.toFixed(2));
        }
        return { category, entries: acc.entries, metrics };
      })
      .sort((a, b) => {
        const primaryMetric = metricOptions[0]?.key || '__entries';
        return (b.metrics[primaryMetric] || 0) - (a.metrics[primaryMetric] || 0);
      });

    if (breakdownRows.length > 0) {
      breakdowns.push({
        fieldKey: catField.key,
        fieldLabel: catField.label,
        distinctCount: breakdownRows.length,
        rows: breakdownRows,
      });
    }
  }

  // Fallback breakdown by Form Name if no categorical fields exist yet
  if (breakdowns.length === 0 && rows.length > 0) {
    const formNameMap = new Map(forms.map((f) => [f.id, f.name]));
    const byForm = new Map<string, number>();
    for (const r of rows) {
      const fn = formNameMap.get(r.formId) || 'Form';
      byForm.set(fn, (byForm.get(fn) || 0) + 1);
    }
    breakdowns.push({
      fieldKey: '__form',
      fieldLabel: 'Form',
      distinctCount: byForm.size,
      rows: Array.from(byForm.entries())
        .map(([category, entries]) => ({
          category,
          entries,
          metrics: { __entries: entries },
        }))
        .sort((a, b) => b.entries - a.entries),
    });
  }

  // 4. Build Per-Form Impact Summaries (lets users inspect & click into each form directly)
  const formSummaries: FormImpactCardSummary[] = forms
    .map((form) => {
      const formRows = rows.filter((r) => r.formId === form.id);
      const verifiedCount = formRows.filter((r) => r.status === 'verified').length;
      return {
        formId: form.id,
        formName: form.name,
        projectId: form.projectId,
        projectName: projectMap.get(form.projectId) || 'Project',
        entries: formRows.length,
        verifiedPct: formRows.length ? Math.round((verifiedCount / formRows.length) * 100) : 0,
        highlights: buildCompactHighlights(formRows, form),
      };
    })
    .sort((a, b) => b.entries - a.entries);

  return {
    scopeLabel,
    totalRecords: rows.length,
    kpiCards: finalKpiCards,
    metricOptions,
    breakdowns,
    formSummaries,
  };
}
