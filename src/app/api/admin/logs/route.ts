import { getServiceClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;
    const supabase = getServiceClient();

    // Fetch the 50 most recent logs
    const { data: logs, error } = await supabase
      .from('system_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    // If the table doesn't exist yet, return empty array instead of throwing 500 error
    if (error && error.code === '42P01') {
      return NextResponse.json({ success: true, logs: [] });
    }
    
    if (error) throw error;

    return NextResponse.json({
      success: true,
      logs: logs || [],
    });
  } catch (error: unknown) {
    console.error("Logs API Error:", error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
