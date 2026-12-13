import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import * as XLSX from 'npm:xlsx@0.18.5'

const RESEND_KEY = Deno.env.get('RESEND_API_KEY')!
const FROM_EMAIL = 'SiteTrack <reports@sitetrack.app>'

function getAnomaly(row: any): string {
  if (row.check_in && !row.check_out) return 'MISSING CHECK-OUT'
  if (!row.check_in && row.check_out) return 'MISSING CHECK-IN'
  if (row.check_in && row.check_out) {
    const h = (new Date(row.check_out).getTime() - new Date(row.check_in).getTime()) / 3600000
    if (h > 13) return 'OVERTIME'
  }
  return 'OK'
}

function fmtTime(ts: string | null): string {
  if (!ts) return ''
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

serve(async (req) => {
  const cronSecret = Deno.env.get('CRON_SECRET')!
  if (req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  // Last month range
  const now       = new Date()
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const monthEnd  = new Date(now.getFullYear(), now.getMonth(), 0)
  const dateFrom  = lastMonth.toISOString().slice(0, 10)
  const dateTo    = monthEnd.toISOString().slice(0, 10)
  const monthLabel = lastMonth.toLocaleString('en-GB', { month: 'long', year: 'numeric' })
  const fileMonth  = lastMonth.toISOString().slice(0, 7)

  // Fetch all supervisors
  const { data: supervisors } = await supabase
    .from('users')
    .select('id, email, firstname, name')
    .eq('role', 'supervisor')

  const results: string[] = []

  for (const sup of supervisors ?? []) {
    // Workers under this supervisor
    const { data: workers } = await supabase
      .from('users')
      .select('id, firstname, name')
      .eq('supervisor_id', sup.id)

    if (!workers?.length) continue

    const workerIds = workers.map((w: any) => w.id)

    // Timesheets for last month
    const { data: rows } = await supabase
      .from('timesheets')
      .select('*, projects(name)')
      .in('worker_id', workerIds)
      .gte('date', dateFrom)
      .lte('date', dateTo)
      .order('date')
      .order('check_in')

    if (!rows?.length) continue

    // Build sheet data
    const sheetData = rows.map((t: any) => {
      const worker = workers.find((w: any) => w.id === t.worker_id)
      return {
        'Last Name':      worker?.name      ?? '',
        'First Name':     worker?.firstname ?? '',
        'Date':           t.date,
        'Check-in Time':  fmtTime(t.check_in),
        'Check-out Time': fmtTime(t.check_out),
        'Project Name':   t.projects?.name ?? '',
        'Location':       t.location_status_in ?? '',
        'Anomaly':        getAnomaly(t)
      }
    })

    const ws = XLSX.utils.json_to_sheet(sheetData)

    // Column widths
    ws['!cols'] = [14, 14, 12, 13, 14, 24, 12, 18].map(w => ({ wch: w }))

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Timesheets')
    const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' })

    // Send via Resend
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_KEY}`,
        'Content-Type':  'application/json'
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to:   sup.email,
        subject: `SiteTrack — Report ${monthLabel}`,
        html: `
          <div style="font-family:sans-serif;max-width:520px">
            <h2 style="color:#f97316">SiteTrack Monthly Report</h2>
            <p>Hello ${sup.firstname},</p>
            <p>Please find attached the timesheet report for <strong>${monthLabel}</strong>
               covering your team of <strong>${workers.length} worker${workers.length !== 1 ? 's' : ''}</strong>.</p>
            <p style="color:#6b7280;font-size:13px">
              ${rows.length} session${rows.length !== 1 ? 's' : ''} recorded &nbsp;·&nbsp;
              ${rows.filter((r: any) => getAnomaly(r) !== 'OK').length} anomal${rows.filter((r: any) => getAnomaly(r) !== 'OK').length !== 1 ? 'ies' : 'y'}
            </p>
            <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
            <p style="color:#9ca3af;font-size:12px">SiteTrack &mdash; Workforce tracking</p>
          </div>
        `,
        attachments: [{
          filename: `SiteTrack_${fileMonth}_${sup.name}.xlsx`,
          content:  base64
        }]
      })
    })

    results.push(`${sup.email}: ${res.ok ? 'sent' : `error ${res.status}`}`)
  }

  return new Response(JSON.stringify({ ok: true, results }), {
    headers: { 'Content-Type': 'application/json' }
  })
})
