import { getSupabaseAdminClient } from '../_supabaseAdmin.js';

const BUCKET_NAME = 'card-attachments';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB no fallback base64 serverless

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const BLOCKED_MIMES = new Set(['image/svg+xml', 'text/html', 'application/javascript']);

function sanitizeSegment(value: string, fallback: string): string {
  return (
    String(value || fallback)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || fallback
  );
}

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
    const {
      attachmentId,
      fileName,
      contentType,
      base64Data,
      workspaceId,
      projectId,
      taskId,
    } = body;

    if (!attachmentId || !base64Data || typeof base64Data !== 'string') {
      return res.status(400).json({ success: false, error: 'Dados de upload inválidos.' });
    }

    const cleanMime = String(contentType || 'application/octet-stream').toLowerCase().trim();
    if (
      BLOCKED_MIMES.has(cleanMime) ||
      !ALLOWED_MIME_PREFIXES.some((prefix) => cleanMime.startsWith(prefix))
    ) {
      return res.status(400).json({ success: false, error: 'Tipo de arquivo não permitido.' });
    }

    // Remove eventual prefixo data:...;base64,
    const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(rawBase64, 'base64');

    if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'Arquivo excede o limite permitido para upload via servidor.',
      });
    }

    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      return res.status(503).json({
        success: false,
        error: 'Supabase Storage administrativo não configurado no servidor.',
      });
    }

    // Garante que o bucket público card-attachments exista
    try {
      const { data: existingBucket } = await adminClient.storage.getBucket(BUCKET_NAME);
      if (!existingBucket) {
        await adminClient.storage.createBucket(BUCKET_NAME, {
          public: true,
          fileSizeLimit: 104857600,
        });
      } else if (!existingBucket.public) {
        await adminClient.storage.updateBucket(BUCKET_NAME, { public: true });
      }
    } catch {
      try {
        await adminClient.storage.createBucket(BUCKET_NAME, {
          public: true,
          fileSizeLimit: 104857600,
        });
      } catch {
        // Bucket já existe
      }
    }

    const wsSeg = sanitizeSegment(workspaceId || 'workspace', 'workspace');
    const projSeg = sanitizeSegment(projectId || 'board', 'board');
    const taskSeg = sanitizeSegment(taskId || 'card', 'card');
    const cleanName = sanitizeSegment(fileName || 'anexo', 'anexo');
    const safeId = sanitizeSegment(attachmentId, `att-${Date.now()}`);
    const storagePath = `${wsSeg}/${projSeg}/${taskSeg}/${safeId}-${cleanName}`;

    const { error: uploadErr } = await adminClient.storage
      .from(BUCKET_NAME)
      .upload(storagePath, buffer, {
        contentType: cleanMime,
        cacheControl: '31536000',
        upsert: true,
      });

    if (uploadErr) {
      return res.status(500).json({
        success: false,
        error: uploadErr.message || 'Falha ao enviar arquivo para o Supabase Storage.',
      });
    }

    const { data: pubData } = adminClient.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
    let finalUrl = pubData?.publicUrl || '';

    if (!finalUrl) {
      const { data: signedData } = await adminClient.storage
        .from(BUCKET_NAME)
        .createSignedUrl(storagePath, 60 * 60 * 24 * 30);
      finalUrl = signedData?.signedUrl || '';
    }

    if (!finalUrl) {
      return res.status(500).json({
        success: false,
        error: 'Arquivo enviado, mas não foi possível gerar a URL de acesso.',
      });
    }

    return res.status(200).json({
      success: true,
      url: finalUrl,
      storageBucket: BUCKET_NAME,
      storagePath,
      storageProvider: 'supabase',
    });
  } catch (err: any) {
    console.error('[API /api/media/upload] Erro:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro interno no upload de mídia.',
    });
  }
}
