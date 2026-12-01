// RYT-198 (ADR 063): the one-off copy of the Supabase Storage buckets to R2 and the cut-over that
// emptied them are done (1 December 2026). The function stays deployed only so its address answers
// 410 Gone: it no longer reads, copies or removes anything.
Deno.serve(() => new Response('Gone', { status: 410 }))
