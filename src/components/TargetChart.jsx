import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { HOURS_PER_WORKDAY } from '../lib/holidays'

// Self-contained design tokens so this component can be dropped into any page
// (supervisor, worker, planning) without depending on that page's local palette.
const C = {
  bg:          'oklch(0.99 0.002 240)',
  surface:     'oklch(0.96 0.006 240)',
  border:      'oklch(0.88 0.015 240)',
  accent:      'oklch(0.32 0.12 250)',
  accentBg:    'oklch(0.93 0.04 250)',
  accentBorder:'oklch(0.78 0.10 250)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
  greenText:   'oklch(0.32 0.14 155)',
}

const thStyle = { fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', padding: '10px 14px', textAlign: 'start', fontFamily: 'inherit' }
const tdStyle = { padding: '11px 14px', fontSize: 14, color: C.textPrimary, textAlign: 'start' }

// ── DUAL LINE CHART (יעד vs ביצוע) ──────────────────────────────────────────────
// Validated categorical pair (dataviz skill, slots 1+3): target #2a78d6 (blue),
// actual #1baf7a (aqua) — CVD ΔE 23.1, normal-vision ΔE 24.0, both clear of the
// adjacent floor. The aqua mark sits below 3:1 contrast on this light surface
// (2.74:1, WARN-band) — mitigated here via the required relief: a legend, direct
// end-value labels, and this table-view twin, so the value is never color-only.
const CHART_COLORS = { target: '#2a78d6', actual: '#1baf7a' }

// Monotone cubic (Fritsch–Carlson) spline for the "actual" line — smoother than
// straight segments but, unlike a naive Catmull-Rom spline, never overshoots past
// its data points. A plain Catmull-Rom curve rings around a 0→spike→0 pattern
// (e.g. one high-hours day between two zero days) and dips below the baseline,
// which reads as negative hours; monotone interpolation is clamped per-segment
// to the endpoints' own range so that can't happen.
function buildSmoothPath(points) {
  const n = points.length
  if (n < 2) return ''
  if (n === 2) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)} L ${points[1][0].toFixed(1)} ${points[1][1].toFixed(1)}`

  const xs = points.map(p => p[0])
  const ys = points.map(p => p[1])
  const h = []   // segment widths
  const d = []   // secant slopes
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i]
    d[i] = h[i] !== 0 ? (ys[i + 1] - ys[i]) / h[i] : 0
  }

  // Initial tangents
  const m = new Array(n)
  m[0] = d[0]
  m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) {
    m[i] = (d[i - 1] === 0 || d[i] === 0 || (d[i - 1] > 0) !== (d[i] > 0)) ? 0 : (d[i - 1] + d[i]) / 2
  }

  // Clamp tangents so each segment stays monotone (Fritsch–Carlson step 2)
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    if (a < 0) m[i] = 0
    if (b < 0) m[i + 1] = 0
    const s = a * a + b * b
    if (s > 9) {
      const tau = 3 / Math.sqrt(s)
      m[i] = tau * a * d[i]
      m[i + 1] = tau * b * d[i]
    }
  }

  let path = `M ${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const c1x = xs[i] + h[i] / 3
    const c1y = ys[i] + m[i] * h[i] / 3
    const c2x = xs[i + 1] - h[i] / 3
    const c2y = ys[i + 1] - m[i + 1] * h[i] / 3
    path += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${xs[i + 1].toFixed(1)} ${ys[i + 1].toFixed(1)}`
  }
  return path
}

// Center-stepped path for the target line — it's a capacity step (8.5h or 0), not a
// continuous quantity, so stairs read truer than a diagonal zigzag between points.
function buildStepPath(points) {
  if (points.length === 0) return ''
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`
  for (let i = 1; i < points.length; i++) {
    const [xPrev, yPrev] = points[i - 1]
    const [xCur, yCur] = points[i]
    const xMid = (xPrev + xCur) / 2
    d += ` L ${xMid.toFixed(1)} ${yPrev.toFixed(1)} L ${xMid.toFixed(1)} ${yCur.toFixed(1)} L ${xCur.toFixed(1)} ${yCur.toFixed(1)}`
  }
  return d
}

function LegendLineKey({ color, label, dashed }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <svg width="16" height="8" style={{ flexShrink: 0 }}>
        <line x1="1" y1="4" x2="15" y2="4" stroke={color} strokeWidth="2.25" strokeLinecap="round" strokeDasharray={dashed ? '3.5 3' : undefined} />
      </svg>
      <span style={{ fontSize: 12, color: C.textMuted, fontWeight: 500 }}>{label}</span>
    </div>
  )
}

function StatChip({ label, value, color }) {
  return (
    <div style={{ flex: 1, minWidth: 90, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '9px 14px' }}>
      <p style={{ fontSize: 10.5, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</p>
      <p style={{ fontSize: 19, fontWeight: 700, color: color || C.textPrimary, marginTop: 2, fontFamily: 'inherit' }}>{value}</p>
    </div>
  )
}

export function DualLineChart({ series, unitLabel, viewKey }) {
  const { t } = useLanguage()
  const [hoverIdx, setHoverIdx] = useState(null)
  const [showTable, setShowTable] = useState(false)

  if (series.length === 0) {
    return <p style={{ padding: '20px 0', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('chart.noData')}</p>
  }

  const W = 640, H = 240
  const padL = 32, padR = 16, padT = 16, padB = 24
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const n = series.length

  const totalTarget = series.reduce((a, d) => a + d.target, 0)
  const totalActual = series.reduce((a, d) => a + d.actual, 0)
  const completion = totalTarget > 0 ? Math.round(totalActual / totalTarget * 100) : 0
  const completionColor = completion >= 95 ? C.greenText : completion >= 70 ? 'oklch(0.55 0.18 55)' : 'oklch(0.46 0.2 25)'

  const maxVal = Math.max(HOURS_PER_WORKDAY, ...series.map(d => d.target), ...series.map(d => d.actual), 1) * 1.25
  const x = i => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2)
  const y = v => padT + plotH - (v / maxVal) * plotH

  const targetPts = series.map((d, i) => [x(i), y(d.target)])
  const actualPts = series.map((d, i) => [x(i), y(d.actual)])
  const targetPath = buildStepPath(targetPts)
  const actualPath = buildSmoothPath(actualPts)
  const baseY = (padT + plotH).toFixed(1)
  const areaPath = `${actualPath} L ${x(n - 1).toFixed(1)} ${baseY} L ${x(0).toFixed(1)} ${baseY} Z`

  const yTicks = [0, maxVal / 2, maxVal]
  const xLabelEvery = n > 20 ? Math.ceil(n / 8) : n > 10 ? 2 : 1
  const last = series[n - 1]
  const hovered = hoverIdx != null ? series[hoverIdx] : null
  const tooltipLeftPct = hoverIdx != null ? Math.min(88, Math.max(12, (x(hoverIdx) / W) * 100)) : 0
  // Anchor the tooltip right next to the hovered point(s) instead of a fixed chart
  // edge — otherwise it can still cover whichever side of the curve happens to sit
  // at that edge (e.g. the baseline is always near the bottom, so a bottom-pinned
  // tooltip would just trade "covers the peak" for "covers the 0h points below it").
  let tooltipPlaceAbove = false, tooltipTopPct = 0, tooltipBottomPct = 0
  if (hovered) {
    const topYSvg = Math.min(y(hovered.target), y(hovered.actual))
    const bottomYSvg = Math.max(y(hovered.target), y(hovered.actual))
    tooltipPlaceAbove = (topYSvg - padT) > ((padT + plotH) - bottomYSvg)
    tooltipTopPct = (topYSvg / H) * 100
    tooltipBottomPct = (bottomYSvg / H) * 100
  }

  function handleMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width === 0) return
    const relX = (e.clientX - rect.left) / rect.width * W
    let idx = Math.round(((relX - padL) / plotW) * (n - 1))
    setHoverIdx(Math.max(0, Math.min(n - 1, idx)))
  }

  return (
    <div>
      {/* Title + legend + table toggle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 120 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: C.textPrimary, letterSpacing: '-0.01em' }}>{t('chart.title')}</p>
          <p style={{ fontSize: 11, color: C.textDim, marginTop: 1 }}>{unitLabel}</p>
        </div>
        <LegendLineKey color={CHART_COLORS.target} dashed label={t('chart.target')} />
        <LegendLineKey color={CHART_COLORS.actual} label={t('chart.actual')} />
        <button
          onClick={() => setShowTable(v => !v)}
          style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 7, padding: '5px 11px', fontSize: 11, fontWeight: 600, color: C.textMuted, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', transition: 'border-color 0.15s, color 0.15s' }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = C.accentBorder; e.currentTarget.style.color = C.accent }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.textMuted }}
        >
          {showTable ? t('chart.viewChart') : t('chart.viewTable')}
        </button>
      </div>

      {/* Stat chips */}
      <div key={`stats-${viewKey}`} style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', animation: 'stFadeInUp 0.35s ease both' }}>
        <StatChip label={t('chart.target')} value={`${totalTarget.toFixed(1)}h`} />
        <StatChip label={t('chart.actual')} value={`${totalActual.toFixed(1)}h`} />
        <StatChip label={t('chart.completion')} value={`${completion}%`} color={completionColor} />
      </div>

      {showTable ? (
        <div style={{ maxHeight: 220, overflowY: 'auto', border: `1px solid ${C.border}`, borderRadius: 10, animation: 'stFadeIn 0.2s ease' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ position: 'sticky', top: 0, background: C.surface, zIndex: 1 }}>
              <tr>
                <th style={thStyle}>{t('table.date')}</th>
                <th style={thStyle}>{t('chart.target')}</th>
                <th style={thStyle}>{t('chart.actual')}</th>
              </tr>
            </thead>
            <tbody>
              {series.map((d, i) => (
                <tr key={i}>
                  <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}>{d.fullLabel}</td>
                  <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', color: C.textMuted }}>{d.target.toFixed(1)}h</td>
                  <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', fontWeight: 600, color: C.textPrimary }}>{d.actual.toFixed(1)}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ position: 'relative' }} key={`chart-${viewKey}`}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair', overflow: 'visible' }}
            onMouseMove={handleMove}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="dualChartArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS.actual} stopOpacity="0.18" />
                <stop offset="100%" stopColor={CHART_COLORS.actual} stopOpacity="0" />
              </linearGradient>
            </defs>

            {yTicks.map((v, i) => (
              <g key={i}>
                <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke={C.border} strokeWidth="1" />
                <text x={padL - 7} y={y(v) + 3} textAnchor="end" fontSize="9" fill={C.textDim} fontFamily="inherit">{v.toFixed(1)}</text>
              </g>
            ))}
            <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke={C.textDim} strokeOpacity="0.4" strokeWidth="1" />

            {series.map((d, i) => (
              (i % xLabelEvery === 0 || i === n - 1) && (
                <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="9" fill={C.textDim} fontFamily="inherit">{d.label}</text>
              )
            ))}

            {/* Reveal animation: scaleX from the left edge, replayed on mount/view switch via the keyed wrapper */}
            <g style={{ transformOrigin: `${padL}px center`, animation: 'stChartReveal 0.55s cubic-bezier(0.22,1,0.36,1) both' }}>
              <path d={areaPath} fill="url(#dualChartArea)" stroke="none" />
              <path d={targetPath} fill="none" stroke={CHART_COLORS.target} strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />
              <path d={actualPath} fill="none" stroke={CHART_COLORS.actual} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* End-of-series markers + direct value labels */}
            <g style={{ animation: 'stMarkerPop 0.3s cubic-bezier(0.34,1.56,0.64,1) 0.45s both' }}>
              <circle cx={x(n - 1)} cy={y(last.target)} r="4" fill={CHART_COLORS.target} stroke={C.surface} strokeWidth="2" style={{ transformOrigin: `${x(n - 1)}px ${y(last.target)}px` }} />
              <circle cx={x(n - 1)} cy={y(last.actual)} r="4.5" fill={CHART_COLORS.actual} stroke={C.surface} strokeWidth="2" style={{ transformOrigin: `${x(n - 1)}px ${y(last.actual)}px` }} />
            </g>
            <text x={x(n - 1) - 9} y={y(last.target) - 8} textAnchor="end" fontSize="10" fontWeight="700" fill={C.textMuted} fontFamily="inherit">{last.target.toFixed(1)}h</text>
            <text x={x(n - 1) - 9} y={y(last.actual) + 16} textAnchor="end" fontSize="10" fontWeight="700" fill={C.textMuted} fontFamily="inherit">{last.actual.toFixed(1)}h</text>

            {hovered && (
              <g>
                <line x1={x(hoverIdx)} x2={x(hoverIdx)} y1={padT} y2={padT + plotH} stroke={C.textDim} strokeWidth="1" strokeDasharray="2 2" />
                <circle cx={x(hoverIdx)} cy={y(hovered.target)} r="5" fill={CHART_COLORS.target} stroke={C.surface} strokeWidth="2" />
                <circle cx={x(hoverIdx)} cy={y(hovered.actual)} r="5.5" fill={CHART_COLORS.actual} stroke={C.surface} strokeWidth="2" />
              </g>
            )}
          </svg>

          {hovered && (
            <div style={{
              position: 'absolute', left: `${tooltipLeftPct}%`,
              ...(tooltipPlaceAbove
                ? { bottom: `calc(${100 - tooltipTopPct}% + 10px)` }
                : { top: `calc(${tooltipBottomPct}% + 10px)` }),
              pointerEvents: 'none', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10,
              padding: '8px 12px', boxShadow: '0 6px 20px rgba(0,0,0,0.14)', whiteSpace: 'nowrap', zIndex: 2,
              animation: 'stTooltipIn 0.12s ease both',
            }}>
              <p style={{ fontSize: 10.5, color: C.textDim, marginBottom: 5, fontWeight: 600 }}>{hovered.fullLabel}</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 10, height: 2, background: CHART_COLORS.target, display: 'inline-block', borderRadius: 1 }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.textPrimary, fontFamily: 'ui-monospace, monospace' }}>{hovered.target.toFixed(1)}h</span>
                <span style={{ fontSize: 11, color: C.textMuted }}>{t('chart.target')}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                <span style={{ width: 10, height: 2, background: CHART_COLORS.actual, display: 'inline-block', borderRadius: 1 }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.textPrimary, fontFamily: 'ui-monospace, monospace' }}>{hovered.actual.toFixed(1)}h</span>
                <span style={{ fontSize: 11, color: C.textMuted }}>{t('chart.actual')}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── SEGMENTED TOGGLE (Monthly / Annual) — exactly two options, pill slides between them ──

export function SegmentedToggle({ value, onChange, options }) {
  const activeIdx = options.findIndex(o => o.value === value)
  return (
    <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${options.length}, 1fr)`, direction: 'ltr', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 3 }}>
      <div style={{
        position: 'absolute', top: 3, bottom: 3, left: 3,
        width: `calc(${100 / options.length}% - 3px)`,
        transform: `translateX(${activeIdx * 100}%)`,
        background: C.surface, borderRadius: 7, boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
        transition: 'transform 0.25s cubic-bezier(0.4,0,0.2,1)',
      }} />
      {options.map(opt => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          style={{
            position: 'relative', zIndex: 1, border: 'none', background: 'transparent',
            borderRadius: 7, padding: '6px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
            fontFamily: 'inherit', color: value === opt.value ? C.textPrimary : C.textDim,
            transition: 'color 0.2s',
          }}
        >{opt.label}</button>
      ))}
    </div>
  )
}
