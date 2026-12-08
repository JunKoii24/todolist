function escapeXml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getIsoWeekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = dt.getUTCDay();
  return day === 0 ? 7 : day;
}

const LIQUID_PASTEL_PALETTE = [
  '#F68D77', // coral
  '#FFC48C', // peach
  '#7EE0B8', // mint
  '#7CC4FA', // sky
  '#B8A2FF', // lavender
  '#F29BC0', // rose
  '#6CD4B8', // seafoam
];

const RING_SEGMENTS = [
  { color: '#FFC48C', name: 'peach' },    // top-right
  { color: '#7EE0B8', name: 'mint' },     // bottom-right
  { color: '#F68D77', name: 'coral' },    // bottom-left
  { color: '#B8A2FF', name: 'lavender' }, // top-left
];

export function renderMultiSegmentRing({
  completed = 0,
  total = 0,
  label = '',
  size = 144,
  strokeWidth = 14,
} = {}) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeDone = Math.max(0, Math.min(safeTotal || Infinity, Number(completed) || 0));
  const pct = safeTotal > 0 ? Math.max(0, Math.min(1, safeDone / safeTotal)) : 0;

  const r = (size - strokeWidth - 4) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const segCount = RING_SEGMENTS.length;
  const gap = 5;
  const segLen = circ / segCount - gap;
  const activeArcTotal = pct * circ;

  const trackArcs = RING_SEGMENTS.map((seg, i) => {
    const rot = -90 + i * (360 / segCount);
    return `
      <circle
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="${seg.color}"
        stroke-opacity="0.22"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}"
        stroke-linecap="round"
        transform="rotate(${rot} ${cx} ${cy})"
      />
    `;
  }).join('');

  const activeArcs = RING_SEGMENTS.map((seg, i) => {
    const segStart = i * (circ / segCount);
    const fillForSeg = Math.max(0, Math.min(segLen, activeArcTotal - segStart));
    if (fillForSeg <= 0.4) return '';
    const rot = -90 + i * (360 / segCount);
    return `
      <circle
        class="multi-ring-segment"
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="${seg.color}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${fillForSeg.toFixed(2)} ${(circ - fillForSeg).toFixed(2)}"
        stroke-linecap="round"
        transform="rotate(${rot} ${cx} ${cy})"
      />
    `;
  }).join('');

  const centerNum = safeTotal > 0 ? String(safeDone) : '0';
  const caption = label || (safeTotal > 0 ? `${safeDone} / ${safeTotal}` : '0 / 0');

  return `
    <div class="multi-ring-wrap" data-testid="multi-segment-ring">
      <svg class="multi-ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${escapeXml(caption)}">
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${(r - strokeWidth * 0.65).toFixed(1)}"
          fill="var(--glass-pill-bg)"
          stroke="var(--glass-rim-soft)"
          stroke-width="1"
        />
        ${trackArcs}
        ${activeArcs}
        <text
          x="${cx}"
          y="${cy}"
          text-anchor="middle"
          dominant-baseline="central"
          class="multi-ring-value tabular"
        >${escapeXml(centerNum)}</text>
      </svg>
      <div class="multi-ring-caption">${escapeXml(caption)}</div>
    </div>
  `;
}

export function renderProgressRing(percent, size = 76, strokeWidth = 7) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return `
    <svg class="progress-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <defs>
        <linearGradient id="progress-ring-rainbow" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#F68D77" />
          <stop offset="35%" stop-color="#FFC48C" />
          <stop offset="70%" stop-color="#7EE0B8" />
          <stop offset="100%" stop-color="#B8A2FF" />
        </linearGradient>
      </defs>
      <circle
        class="progress-ring-track"
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="var(--border-subtle)"
        stroke-width="${strokeWidth}"
      />
      <circle
        class="progress-ring-fill"
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="url(#progress-ring-rainbow)"
        stroke-width="${strokeWidth}"
        stroke-linecap="round"
        stroke-dasharray="${circ.toFixed(2)}"
        stroke-dashoffset="${offset.toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
      />
      <text
        x="${cx}"
        y="${cy}"
        text-anchor="middle"
        dominant-baseline="central"
        class="progress-ring-label"
      >${pct}%</text>
    </svg>
  `;
}

function computeLevel(cell) {
  if (typeof cell.level === 'number') return Math.max(0, Math.min(4, cell.level));
  const rate =
    typeof cell.rate === 'number'
      ? cell.rate
      : cell.scheduledCount > 0
        ? Math.round(((cell.completedCount ?? cell.count ?? 0) / cell.scheduledCount) * 100)
        : (cell.completedCount ?? cell.count ?? 0) > 0
          ? 100
          : 0;
  if (rate <= 0) return 0;
  if (rate < 30) return 1;
  if (rate < 60) return 2;
  if (rate < 90) return 3;
  return 4;
}

export function renderHeatmapSvg(cells = [], { weekStart = 1, lang = 'en', accentColor = null } = {}) {
  if (!Array.isArray(cells) || cells.length === 0) {
    return '<div class="chart-empty">No heatmap data</div>';
  }

  const sorted = [...cells].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const firstDate = sorted[0].date;
  const firstIso = getIsoWeekday(firstDate);
  const offsetDays = weekStart === 7 ? (firstIso === 7 ? 0 : firstIso) : firstIso - 1;

  const cellSize = 11;
  const gap = 3;
  const step = cellSize + gap;
  const leftPad = 30;
  const topPad = 20;

  const totalSlots = offsetDays + sorted.length;
  const totalCols = Math.ceil(totalSlots / 7);
  const width = leftPad + totalCols * step + 8;
  const height = topPad + 7 * step + 8;

  const dayNames =
    lang === 'vi'
      ? weekStart === 7
        ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
        : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
      : weekStart === 7
        ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const monthLocale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const monthFmt = new Intl.DateTimeFormat(monthLocale, { month: 'short', timeZone: 'UTC' });

  let monthLabelsSvg = '';
  let lastMonth = '';
  const rectsSvg = [];

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const slot = offsetDays + i;
    const col = Math.floor(slot / 7);
    const row = slot % 7;
    const x = leftPad + col * step;
    const y = topPad + row * step;

    const ym = String(item.date).slice(0, 7);
    if (row === 0 && ym !== lastMonth) {
      lastMonth = ym;
      const [yy, mm] = ym.split('-').map(Number);
      const label = monthFmt.format(new Date(Date.UTC(yy, mm - 1, 1, 12, 0, 0)));
      monthLabelsSvg += `<text x="${x}" y="12" class="svg-axis-label">${escapeXml(label)}</text>`;
    }

    const level = computeLevel(item);
    const done = item.completedCount ?? item.completed ?? item.count ?? 0;
    const total = item.scheduledCount ?? item.dueCount ?? item.total ?? 0;
    const rate = typeof item.rate === 'number' ? item.rate : total > 0 ? Math.round((done / total) * 100) : 0;

    let fill = `var(--heat-${level})`;
    let fillOpacity = '1';
    if (accentColor && level > 0) {
      fill = accentColor;
      fillOpacity = ['0.16', '0.36', '0.58', '0.80', '1'][level] || '1';
    }

    const titleText =
      total > 0
        ? `${item.date}: ${done}/${total} (${rate}%)`
        : `${item.date}: ${done}`;

    rectsSvg.push(
      `<rect class="heatmap-cell" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="3.5" fill="${escapeXml(fill)}" fill-opacity="${fillOpacity}" data-date="${escapeXml(item.date)}" data-level="${level}"><title>${escapeXml(titleText)}</title></rect>`,
    );
  }

  const rowLabelsSvg = [0, 2, 4, 6]
    .map((r) => {
      const y = topPad + r * step + 9;
      return `<text x="0" y="${y}" class="svg-axis-label">${escapeXml(dayNames[r])}</text>`;
    })
    .join('');

  return `
    <svg class="insights-svg heatmap-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Activity heatmap">
      ${monthLabelsSvg}
      ${rowLabelsSvg}
      ${rectsSvg.join('')}
    </svg>
  `;
}

export function renderTrendChartSvg(points = [], { accentColor = 'var(--accent)' } = {}) {
  if (!Array.isArray(points) || points.length === 0) {
    return '<div class="chart-empty">No trend data</div>';
  }

  const width = 560;
  const height = 210;
  const padLeft = 38;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const isAll = accentColor === 'var(--accent)';

  const normalized = points.map((p, idx) => {
    const val = Math.max(0, Math.min(100, Number(p.rate ?? p.completionRate ?? p.value ?? 0)));
    const label = p.label || (p.date ? String(p.date).slice(5) : `#${idx + 1}`);
    return {
      date: p.date || label,
      label,
      rate: val,
      completed: p.completedCount ?? p.completed ?? 0,
      scheduled: p.scheduledCount ?? p.total ?? 0,
    };
  });

  const coords = normalized.map((p, i) => {
    const x =
      normalized.length === 1
        ? padLeft + plotW / 2
        : padLeft + (i / (normalized.length - 1)) * plotW;
    const y = padTop + plotH - (p.rate / 100) * plotH;
    return { ...p, x, y };
  });

  const gridLines = [0, 50, 100]
    .map((pct) => {
      const y = padTop + plotH - (pct / 100) * plotH;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" class="svg-grid-line" />
        <text x="${padLeft - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="svg-axis-label">${pct}%</text>
      `;
    })
    .join('');

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 0
      ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
      : '';

  const labelStep = Math.max(1, Math.ceil(coords.length / 7));
  const xLabels = coords
    .filter((_, idx) => idx === 0 || idx === coords.length - 1 || idx % labelStep === 0)
    .map(
      (c) =>
        `<text x="${c.x.toFixed(1)}" y="${height - 8}" text-anchor="middle" class="svg-axis-label">${escapeXml(c.label)}</text>`,
    )
    .join('');

  const showDots = coords.length <= 45;
  const dots = showDots
    ? coords
        .map(
          (c, i) =>
            `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.8" fill="${escapeXml(isAll ? LIQUID_PASTEL_PALETTE[i % LIQUID_PASTEL_PALETTE.length] : accentColor)}" stroke="var(--surface-solid)" stroke-width="1.8"><title>${escapeXml(`${c.date}: ${Math.round(c.rate)}%`)}</title></circle>`,
        )
        .join('')
    : '';

  const strokeUrl = isAll ? 'url(#trend-line-pastel)' : escapeXml(accentColor);

  return `
    <svg class="insights-svg trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Completion trend chart">
      <defs>
        <linearGradient id="trend-line-pastel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#F68D77" />
          <stop offset="34%" stop-color="#FFC48C" />
          <stop offset="68%" stop-color="#7EE0B8" />
          <stop offset="100%" stop-color="#B8A2FF" />
        </linearGradient>
        <linearGradient id="trend-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${escapeXml(isAll ? '#B8A2FF' : accentColor)}" stop-opacity="0.30" />
          <stop offset="100%" stop-color="${escapeXml(isAll ? '#7EE0B8' : accentColor)}" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridLines}
      ${areaPath ? `<path d="${areaPath}" fill="url(#trend-area-grad)" />` : ''}
      ${linePath ? `<path class="trend-line-path" d="${linePath}" fill="none" stroke="${strokeUrl}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />` : ''}
      ${dots}
      ${xLabels}
    </svg>
  `;
}

export function renderWeekdayChartSvg(items = [], { weekStart = 1, lang = 'en', accentColor = 'var(--accent)' } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return '<div class="chart-empty">No weekday data</div>';
  }

  const order = weekStart === 7 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
  const defaultNames =
    lang === 'vi'
      ? { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7', 7: 'CN' }
      : { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' };

  const byDay = new Map();
  items.forEach((item, idx) => {
    const wd = Number(item.isoDay ?? item.weekday ?? item.isoWeekday ?? item.day ?? idx + 1);
    byDay.set(wd, item);
  });

  const ordered = order.map((wd) => {
    const found = byDay.get(wd) || {};
    const rate = Math.max(0, Math.min(100, Math.round(Number(found.rate ?? found.completionRate ?? 0))));
    return {
      weekday: wd,
      label: found.label || defaultNames[wd],
      rate,
      completed: found.completedCount ?? found.completed ?? 0,
      total: found.dueCount ?? found.scheduledCount ?? found.total ?? 0,
    };
  });

  const width = 420;
  const height = 210;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const colW = plotW / ordered.length;
  const barW = Math.min(34, colW * 0.56);
  const isAll = accentColor === 'var(--accent)';

  const baseline = `<line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" class="svg-grid-line" />`;

  const bars = ordered
    .map((d, i) => {
      const cx = padLeft + i * colW + colW / 2;
      const x = cx - barW / 2;
      const h = Math.max(d.rate > 0 ? 5 : 2, (d.rate / 100) * plotH);
      const y = padTop + plotH - h;
      const opacity = d.rate > 0 ? '0.94' : '0.32';
      const barColor = isAll ? LIQUID_PASTEL_PALETTE[i % LIQUID_PASTEL_PALETTE.length] : accentColor;
      const fill = d.rate > 0 ? barColor : 'var(--border-strong)';
      return `
        <g>
          <rect class="weekday-bar-rect" style="transform-origin: ${cx.toFixed(1)}px ${(padTop + plotH).toFixed(1)}px" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="9" fill="${escapeXml(fill)}" fill-opacity="${opacity}">
            <title>${escapeXml(`${d.label}: ${d.rate}% (${d.completed}/${d.total})`)}</title>
          </rect>
          <text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" class="svg-bar-value">${d.rate}%</text>
          <text x="${cx.toFixed(1)}" y="${height - 9}" text-anchor="middle" class="svg-axis-label">${escapeXml(d.label)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg class="insights-svg weekday-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Day of week breakdown chart">
      ${baseline}
      ${bars}
    </svg>
  `;
}
