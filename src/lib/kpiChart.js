// Renders a static horizontal bar chart (actual hours per worker) to a PNG data URL,
// for embedding as an image in the KPI sheet of the Excel export (xlsx can't draw native charts).
export function renderTeamKpiChartPNG(perWorker, expH) {
  const rowH = 26
  const padTop = 46
  const padBottom = 20
  const padLeft = 170
  const padRight = 90
  const chartW = 420
  const width = padLeft + chartW + padRight
  const height = padTop + Math.max(perWorker.length, 1) * rowH + padBottom

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = '#1a1a2e'
  ctx.font = 'bold 15px Arial'
  ctx.textAlign = 'left'
  ctx.fillText('Team Presence — Actual Hours', 14, 24)

  const maxVal = Math.max(expH || 0, ...perWorker.map(d => d.actual), 1) * 1.15

  perWorker.forEach((d, i) => {
    const y = padTop + i * rowH

    ctx.fillStyle = '#333333'
    ctx.font = '12px Arial'
    ctx.textAlign = 'right'
    ctx.fillText(d.name, padLeft - 10, y + rowH / 2 + 4)

    ctx.fillStyle = '#ececec'
    ctx.fillRect(padLeft, y + 4, chartW, rowH - 10)

    const barW = Math.max(2, (d.actual / maxVal) * chartW)
    const color = d.pct >= 100 ? '#2e9e5b' : d.pct >= 50 ? '#d99a2b' : '#d9503f'
    ctx.fillStyle = color
    ctx.fillRect(padLeft, y + 4, barW, rowH - 10)

    ctx.fillStyle = '#333333'
    ctx.textAlign = 'left'
    ctx.fillText(`${d.actual}h (${d.pct}%)`, padLeft + barW + 8, y + rowH / 2 + 4)
  })

  if (expH > 0) {
    const x = padLeft + (expH / maxVal) * chartW
    ctx.strokeStyle = '#555555'
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(x, padTop - 6)
    ctx.lineTo(x, height - padBottom)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#555555'
    ctx.font = '11px Arial'
    ctx.textAlign = 'center'
    ctx.fillText(`Target ${expH}h`, x, padTop - 12)
  }

  return { dataUrl: canvas.toDataURL('image/png'), width, height }
}
