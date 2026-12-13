import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // Verify the caller is an admin
    const json = (body: object, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const authHeader = req.headers.get('Authorization')
    console.log('authHeader present:', !!authHeader)
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401)

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const token = authHeader.replace('Bearer ', '')
    console.log('calling auth.getUser...')
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token)
    console.log('auth result:', user?.id ?? null, authError?.message ?? null)
    if (authError || !user) return json({ error: `Auth failed: ${authError?.message ?? 'no user'}` }, 401)

    const { data: profile } = await supabaseAdmin.from('users').select('role').eq('id', user.id).single()
    console.log('profile role:', profile?.role)
    if (profile?.role !== 'admin') return json({ error: 'Forbidden: not admin' }, 403)

    const body = await req.json()
    console.log('userId to delete:', body?.userId)
    const { userId } = body
    if (!userId) return json({ error: 'Missing userId' }, 400)

    // Clean up all related data before deleting the user (order matters for FK constraints)
    const { error: e1 } = await supabaseAdmin.from('timesheets').delete().eq('worker_id', userId)
    if (e1) throw new Error(`timesheets: ${e1.message}`)

    const { error: e2 } = await supabaseAdmin.from('worker_projects').delete().eq('worker_id', userId)
    if (e2) throw new Error(`worker_projects: ${e2.message}`)

    const { error: e3 } = await supabaseAdmin.from('projects').update({ created_by: null }).eq('created_by', userId)
    if (e3) throw new Error(`projects: ${e3.message}`)

    const { error: e4 } = await supabaseAdmin.from('worker_supervisors').delete().or(`worker_id.eq.${userId},supervisor_id.eq.${userId}`)
    if (e4) throw new Error(`worker_supervisors: ${e4.message}`)

    const { error: e5 } = await supabaseAdmin.from('users').delete().eq('id', userId)
    if (e5) throw new Error(`users: ${e5.message}`)

    // Delete from auth (complete removal)
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId)
    if (deleteError) throw deleteError

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
