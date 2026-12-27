import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { useIsMobile } from '../lib/hooks'

const C = {
  border:      'oklch(0.88 0.015 240)',
  surface:     'oklch(0.96 0.006 240)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.55 0.03 245)',
  line:        '#1f45c4',
  target:      '#1a93a8',
  targetDark:  '#0f6a7a',
  met:         '#2c8a2c',
  missed:      '#c8283c',
}

const fmt = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '')
const isMet = p => p.hours >= p.target
const dotColor = p => (isMet(p) ? C.met : p.inProgress ? C.line : C.missed)

function Stat({ value, label, color, size }) {
  const { t } = useLanguage()
  return (
    <div>
      <p style={{ fontSize: size, fontWeight: 700, color, lineHeight: 1.1, whiteSpace: 'nowrap' }}>
        {fmt(value)}<span style={{ fontSize: 13, fontWeight: 600, marginInlineStart: 4 }}>{t('chart.hourUnit')}</span>
      </p>
      <p style={{ fontSize: 12.5, fontWeight: 600, color: C.textMuted, marginTop: 2 }}>{label}</p>
    </div>
  )
}

function LegendDot({ color, hollow, label }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span style={{ width: 10, height: 10, borderRadius: '50%', boxSizing: 'border-box', background: hollow ? 'transparent' : color, border: `2px solid ${color}` }} />
      {label}
    </span>
  )
}

// Hours worked per month against the supervisor's monthly target.
// `points` comes from buildMonthlyPoints(); null while loading.
export default function MonthlyHoursChart({ points, average }) {
  const { t, lang } = useLanguage()
  const isMobile = useIsMobile()
  const [picked, setPicked] = useState(null)

  if (points == null) {
    return <p style={{ padding: '24px 0', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('chart.loading')}</p>
  }
  if (points.length === 0) {
    return <p style={{ padding: '24px 0', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('chart.noData')}</p>
  }

  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'
  const n = points.length
  const selIdx = picked != null && picked < n ? picked : n - 1
  const sel = points[selIdx]
  // The running month would drag the average down, so it only counts when alone.
  const done = points.filter(p => !p.inProgress)
  const avgBase = done.length > 0 ? done : points
  const avg = avgBase.reduce((a, p) => a + p.hours, 0) / avgBase.length

  const W = 460, H = 270, padX = 34, padT = 30, padB = 62
  const all = points.flatMap(p => [p.hours, p.target])
  const hi = Math.max(...all), lo = Math.min(...all)
  const span = Math.max(hi - lo, hi * 0.15, 1)
  const top = hi + span * 0.12, bottom = Math.max(0, lo - span * 0.12)
  const x = i => (n > 1 ? padX + (i / (n - 1)) * (W - 2 * padX) : W / 2)
  const y = v => padT + (1 - (v - bottom) / (top - bottom)) * (H - padT - padB)
  const halfStep = n > 1 ? (W - 2 * padX) / (n - 1) / 2 : W / 2 - padX

  const linePath = points.map((p, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(p.hours).toFixed(1)}`).join(' ')
  // One flat line while the target stays the same; a month with another target
  // gets its own segment (no vertical risers, they clutter the chart).
  const targetPath = points.map((p, i) => {
    const x0 = Math.max(6, x(i) - halfStep), x1 = Math.min(W - 6, x(i) + halfStep)
    const joined = i > 0 && points[i - 1].target === p.target
    return `${joined ? 'L' : 'M'} ${x0.toFixed(1)} ${y(p.target).toFixed(1)} L ${x1.toFixed(1)} ${y(p.target).toFixed(1)}`
  }).join(' ')

  // Keep the value clear of the lines: under a dip or a point below target.
  const hoursLabelY = i => {
    const p = points[i], prev = points[i - 1], next = points[i + 1]
    const peak = (prev || next) && (!prev || prev.hours <= p.hours) && (!next || next.hours <= p.hours)
    const dip = (prev || next) && (!prev || prev.hours > p.hours) && (!next || next.hours > p.hours)
    return y(p.hours) + (dip || (!isMet(p) && !peak) ? 23 : -14)
  }

  // Target value of the hovered month, shown on its line: the spot closest to
  // the line that hides neither the points nor their hours.
  const TAG_W = 44, TAG_H = 19
  const targetTag = i => {
    const lineY = y(points[i].target)
    const boxes = [i - 1, i, i + 1].filter(j => points[j]).flatMap(j => [
      { l: x(j) - 7, r: x(j) + 7, t: y(points[j].hours) - 7, b: y(points[j].hours) + 7 },
      { l: x(j) - 17, r: x(j) + 17, t: hoursLabelY(j) - 10, b: hoursLabelY(j) + 3 },
    ])
    const left = Math.min(Math.max(x(i) - TAG_W / 2, 2), W - TAG_W - 2)
    const overlap = tagTop => boxes.reduce((sum, b) => sum
      + Math.max(0, Math.min(left + TAG_W, b.r) - Math.max(left, b.l))
      * Math.max(0, Math.min(tagTop + TAG_H, b.b) - Math.max(tagTop, b.t)), 0)
    const tops = []
    for (let d = 4; d <= 60; d += 4) tops.push(lineY - d - TAG_H, lineY + d)
    const inside = tops.filter(v => v >= 1 && v + TAG_H <= H - padB + 14)
    const best = inside.reduce((a, b) => (overlap(b) < overlap(a) ? b : a), inside[0])
    return { left, top: best }
  }

  const shortLabel = p => `${String(p.month + 1).padStart(2, '0')}.${String(p.year).slice(2)}`
  const longLabel = p => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(p.year, p.month, 1))
  const status = p => (isMet(p) ? t('chart.met') : p.inProgress ? t('chart.inProgress') : t('chart.missed'))

  return (
    <div>
      <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 14 : 20, alignItems: isMobile ? 'stretch' : 'center' }}>
        <div style={{ display: 'flex', flexDirection: isMobile ? 'row' : 'column', justifyContent: 'space-between', gap: isMobile ? 12 : 16, flexShrink: 0, minWidth: isMobile ? 0 : 128, alignItems: isMobile ? 'flex-end' : 'stretch' }}>
          <Stat value={avg} label={t('chart.monthlyAvg')} color={C.line} size={isMobile ? 24 : 32} />
          <div>
            <p style={{ fontSize: 13, fontWeight: 700, color: C.textPrimary, marginBottom: 4 }}>{longLabel(sel)}</p>
            <Stat value={sel.hours} label={average ? t('chart.hoursAvgWorker') : t('chart.hoursDone')} color={C.textPrimary} size={isMobile ? 24 : 30} />
          </div>
          <Stat value={sel.target} label={t('chart.target')} color={C.textDim} size={isMobile ? 24 : 30} />
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} style={{ flex: 1, minWidth: 0, width: '100%', height: 'auto', display: 'block', direction: 'ltr' }} onMouseLeave={() => setPicked(null)}>
          <path d={targetPath} fill="none" stroke={C.target} strokeWidth="2" />
          {picked != null && <path d={`M ${Math.max(6, x(selIdx) - halfStep)} ${y(sel.target)} H ${Math.min(W - 6, x(selIdx) + halfStep)}`} stroke={C.targetDark} strokeWidth="4" strokeLinecap="round" />}
          <path d={linePath} fill="none" stroke={C.line} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => {
            const color = dotColor(p)
            const hollow = p.inProgress && !isMet(p)
            return (
              <g key={p.month} role="button" tabIndex={0} aria-label={`${longLabel(p)}: ${fmt(p.hours)} / ${fmt(p.target)} ${t('chart.hourUnit')} — ${status(p)}`}
                style={{ cursor: 'pointer', outline: 'none' }}
                onMouseEnter={() => setPicked(i)} onClick={() => setPicked(i)} onFocus={() => setPicked(i)}>
                <rect x={x(i) - halfStep} y="0" width={halfStep * 2} height={H} fill="transparent" />
                {!hollow && <circle cx={x(i)} cy={y(p.hours)} r="11" fill={color} opacity={i === selIdx ? 0.25 : isMet(p) ? 0 : 0.14} />}
                <circle cx={x(i)} cy={y(p.hours)} r="6" fill={hollow ? 'white' : color} stroke={color} strokeWidth={hollow ? 2.5 : 0} />
                <text x={x(i)} y={hoursLabelY(i)} textAnchor="middle" fontSize="12" fontWeight="700" fill={C.textPrimary} stroke={C.surface} strokeWidth="4" paintOrder="stroke" fontFamily="inherit">{fmt(p.hours)}</text>
                <text transform={`translate(${x(i) + 8} ${H - 34}) rotate(-45)`} textAnchor="end" fontSize="12.5" fontWeight={i === selIdx ? 700 : 500} fill={i === selIdx ? C.line : C.textMuted} fontFamily="inherit">{shortLabel(p)}</text>
              </g>
            )
          })}
          {picked != null && (() => {
            const tag = targetTag(selIdx)
            return (
              <g pointerEvents="none" data-target-tag>
                <rect x={tag.left} y={tag.top} width={TAG_W} height={TAG_H} rx="5" fill={C.targetDark} />
                <text x={tag.left + TAG_W / 2} y={tag.top + 14} textAnchor="middle" fontSize="12" fontWeight="700" fill="white" fontFamily="inherit">{fmt(sel.target)}</text>
              </g>
            )
          })()}
        </svg>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}`, fontSize: 12, fontWeight: 500, color: C.textMuted }}>
        <LegendDot color={C.met} label={t('chart.met')} />
        <LegendDot color={C.missed} label={t('chart.missed')} />
        <LegendDot color={C.line} hollow label={t('chart.inProgress')} />
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 16, height: 2, background: C.target }} />{t('chart.target')}</span>
      </div>
    </div>
  )
}
