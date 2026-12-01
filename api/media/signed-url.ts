import { getSupabaseAdminClient } from '../_supabaseAdmin.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const bucket = String(body.bucket || 'card-attachments').trim();
    const storagePath = String(body.path || '').trim();

    if (!bucket || !storagePath || storagePath.includes('..')) {
      return res.status(400).json({ success: false, error: 'Parâmetros inválidos.' });
    }

    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      return res.status(503).json({
        success: false,
        error: 'Cliente administrativo Supabase não configurado.',
      });
    }

    const { data: signedData, error: signedErr } = await adminClient.storage
      .from(bucket)
      .createSignedUrl(storagePath, 60 * 60 * 24 * 7);

    if (!signedErr && signedData?.signedUrl) {
      return res.status(200).json({
        success: true,
        url: signedData.signedUrl,
      });
    }

    const { data: pubData } = adminClient.storage.from(bucket).getPublicUrl(storagePath);
    if (pubData?.publicUrl) {
      return res.status(200).json({
        success: true,
        url: pubData.publicUrl,
      });
    }

    return res.status(404).json({
      success: false,
      error: signedErr?.message || 'Arquivo não encontrado no Storage.',
    });
  } catch (err: any) {
    console.error('[API /api/media/signed-url] Erro:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro ao gerar URL assinada.',
    });
  }
}
