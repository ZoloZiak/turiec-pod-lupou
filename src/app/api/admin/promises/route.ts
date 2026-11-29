import { NextResponse } from "next/server";
import { getServiceClient } from '@/lib/supabase';
import { requireAdmin } from "@/lib/admin-auth";

export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('promises')
    .select('*')
    .order('created_at', { ascending: false });
    
  return NextResponse.json({ success: true, promises: data || [], error });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const json = await request.json();
  const supabase = getServiceClient();
  
  const { action, promise } = json;
  
  if (action === 'CREATE') {
    const { data, error } = await supabase.from('promises').insert([promise]).select();
    return NextResponse.json({ success: !error, error, data });
  } else if (action === 'UPDATE') {
    const { id, ...rest } = promise;
    const { data, error } = await supabase.from('promises').update(rest).eq('id', id).select();
    return NextResponse.json({ success: !error, error, data });
  } else if (action === 'DELETE') {
    const { id } = promise;
    const { error } = await supabase.from('promises').delete().eq('id', id);
    return NextResponse.json({ success: !error, error });
  }
  
  return NextResponse.json({ success: false, error: "Invalid action" });
}
