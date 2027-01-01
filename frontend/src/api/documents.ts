import { apiFetch, extractErrorMessage } from './client';

export type DocumentStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface DocumentItem {
  id: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  status: DocumentStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export async function listDocuments(): Promise<DocumentItem[]> {
  const response = await apiFetch('/api/documents');
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to load documents.'),
    );
  }
  return (await response.json()) as DocumentItem[];
}

export async function uploadDocument(file: File): Promise<DocumentItem> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await apiFetch('/api/documents/upload', {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to upload PDF.'),
    );
  }
  return (await response.json()) as DocumentItem;
}

export async function deleteDocument(documentId: string): Promise<void> {
  const response = await apiFetch(`/api/documents/${documentId}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to delete document.'),
    );
  }
}

export async function retryDocument(documentId: string): Promise<DocumentItem> {
  const response = await apiFetch(`/api/documents/${documentId}/retry`, {
    method: 'POST',
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to retry document processing.'),
    );
  }

  return (await response.json()) as DocumentItem;
}

export async function fetchDocumentFileBlob(
  documentId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await apiFetch(`/api/documents/${documentId}/file`, {
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to load PDF document.'),
    );
  }

  return response.blob();
}
