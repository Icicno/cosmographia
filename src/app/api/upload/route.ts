import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, requireAdminAndCsrf } from '@/lib/auth';
import {
  MAX_UPLOAD_BYTES,
  UploadError,
  isR2UploadConfigured,
  uploadImageToR2,
} from '@/lib/upload';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
  }

  if (!isR2UploadConfigured()) {
    return NextResponse.json(
      {
        error: 'R2 image upload is not configured on this server',
        code: 'NOT_CONFIGURED',
      },
      { status: 501, headers: NO_STORE_HEADERS }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        error: 'Request must be multipart/form-data',
        code: 'INVALID_FORM_DATA',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const fileEntry = formData.get('file');
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: 'Missing image file field ("file")', code: 'MISSING_FILE' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (fileEntry.size === 0) {
    return NextResponse.json(
      { error: 'Uploaded file is empty', code: 'EMPTY_FILE' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (fileEntry.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      {
        error: `File exceeds maximum upload size of ${MAX_UPLOAD_BYTES} bytes (5 MB)`,
        code: 'FILE_TOO_LARGE',
      },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const result = await uploadImageToR2(bytes, {
      filename: fileEntry.name,
      claimedMimeType: fileEntry.type,
    });

    return NextResponse.json(result, {
      status: 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    if (err instanceof UploadError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: 'Unexpected error while uploading image', code: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
