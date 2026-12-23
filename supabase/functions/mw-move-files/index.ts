// MIDWEST >> one-off, Dec 23 2026: moves staff files out of the public bucket into the private one.
// It takes no input and only ever moves in that direction, so calling it again does nothing once the work is done.
// Taken down after the move (replaced by an answer of 410).
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const FROM = 'vendor-invoices', TO = 'staff-files', BATCH = 200;
const staysPublic = (n: string) => n === 'catalogs' || n === 'planner';

async function list(prefix: string, out: string[]) {
  for (let offset = 0; out.length < BATCH; ) {
    const { data, error } = await db.storage.from(FROM).list(prefix, { limit: 100, offset });
    if (error) throw error;
    for (const f of data) {
      if (!prefix && staysPublic(f.name)) continue;
      const name = prefix ? prefix + '/' + f.name : f.name;
      if (f.id === null) await list(name, out); else out.push(name);
    }
    if (data.length < 100) return;
    offset += 100;
  }
}

Deno.serve(async () => {
  try {
    const names: string[] = []; await list('', names);
    let moved = 0; const failed: string[] = [];
    for (let i = 0; i < names.length; i += 10) {
      await Promise.all(names.slice(i, i + 10).map(async (n) => {
        const { error } = await db.storage.from(FROM).move(n, n, { destinationBucket: TO });
        if (error) failed.push(error.message); else moved++;
      }));
    }
    return Response.json({ found: names.length, moved, failed: failed.length, why: [...new Set(failed)].slice(0, 5) });
  } catch (e) { return Response.json({ error: String((e as Error).message || e) }, { status: 500 }); }
});
