'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { mediaApi, resolveMediaUrl } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { extractImageFromDataTransfer, prepareImageForUpload } from '@/lib/clipboardImage';
import { Input } from '@/components/ui/Input';
import { ClipboardPaste, Image as ImageIcon, Loader2, Upload, X } from 'lucide-react';

interface PromptImageInputProps {
  value: string;
  onChange: (url: string) => void;
  purpose?: string;
  label?: string;
  hint?: string;
  enableGlobalPaste?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  onError?: (message: string | null) => void;
}

export function PromptImageInput({
  value,
  onChange,
  purpose = 'fill_blank_prompt',
  label = 'Prompt Image (Optional — e.g. code output screenshot)',
  hint = 'Upload a file, paste a screenshot directly (Ctrl+V), drag & drop, or paste an image URL.',
  enableGlobalPaste = false,
  onUploadingChange,
  onError,
}: PromptImageInputProps) {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const pasteBoxRef = useRef<HTMLDivElement | null>(null);

  const reportError = useCallback(
    (msg: string | null) => {
      setLocalError(msg);
      onError?.(msg);
    },
    [onError]
  );

  const uploadFile = useCallback(
    async (file: File) => {
      setUploading(true);
      onUploadingChange?.(true);
      reportError(null);
      setPasteHint(null);
      try {
        const { dataUrl, filename } = await prepareImageForUpload(file);
        const uploaded = await mediaApi.upload(dataUrl, filename, purpose);
        onChange(uploaded.url);
      } catch (err) {
        reportError(getErrorMessage(err, 'Failed to upload image'));
      } finally {
        setUploading(false);
        onUploadingChange?.(false);
      }
    },
    [onChange, onUploadingChange, purpose, reportError]
  );

  const handleDataTransferPaste = useCallback(
    (dt: DataTransfer | null | undefined, options: { allowHtmlImg?: boolean } = {}) => {
      const extracted = extractImageFromDataTransfer(dt, options);
      if (!extracted) return false;
      if (extracted.kind === 'file') {
        void uploadFile(extracted.file);
        return true;
      }
      onChange(extracted.url);
      reportError(null);
      setPasteHint(null);
      return true;
    },
    [onChange, reportError, uploadFile]
  );

  const handlePasteZonePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const handled = handleDataTransferPaste(e.clipboardData, { allowHtmlImg: true });
    if (handled) {
      e.preventDefault();
      return;
    }
    const text = e.clipboardData?.getData('text/plain')?.trim() || '';
    if (/^(https?:\/\/|\/api\/v1\/media\/|data:image\/)/i.test(text)) {
      e.preventDefault();
      onChange(text);
      reportError(null);
      setPasteHint(null);
    } else {
      setPasteHint('Clipboard does not contain an image or image URL. Copy an image or press Win+Shift+S, then Ctrl+V.');
    }
  };

  const handleUrlInputPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const handled = handleDataTransferPaste(e.clipboardData, { allowHtmlImg: false });
    if (handled) {
      e.preventDefault();
    }
  };

  const handleClipboardButtonClick = async () => {
    reportError(null);
    setPasteHint(null);

    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
      pasteBoxRef.current?.focus();
      setPasteHint('Click the paste box below and press Ctrl+V (or Cmd+V on Mac) to paste your image.');
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.toLowerCase().startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          const file = new File([blob], `pasted-screenshot.${ext}`, { type: imageType });
          await uploadFile(file);
          return;
        }
      }

      for (const item of items) {
        if (item.types.includes('text/plain')) {
          const blob = await item.getType('text/plain');
          const text = (await blob.text()).trim();
          if (/^(https?:\/\/|\/api\/v1\/media\/|data:image\/)/i.test(text)) {
            onChange(text);
            return;
          }
        }
      }

      pasteBoxRef.current?.focus();
      setPasteHint('No image found on clipboard. Copy an image/screenshot first, then click Paste Image or press Ctrl+V.');
    } catch {
      pasteBoxRef.current?.focus();
      setPasteHint('Browser blocked direct clipboard read — click here and press Ctrl+V (or Cmd+V) to paste.');
    }
  };

  useEffect(() => {
    if (!enableGlobalPaste) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const isTextField =
        active &&
        (active.tagName === 'TEXTAREA' ||
          (active.tagName === 'INPUT' &&
            !['file', 'checkbox', 'radio', 'button'].includes((active as HTMLInputElement).type)));
      const plainText = e.clipboardData?.getData('text/plain')?.trim() || '';
      const hasImageFile = Boolean(extractImageFromDataTransfer(e.clipboardData, { allowHtmlImg: false }));
      if (!hasImageFile) return;
      // Avoid intercepting text/rich-text pastes inside other inputs unless there is no plain text
      if (isTextField && plainText.length > 0) return;

      if (handleDataTransferPaste(e.clipboardData, { allowHtmlImg: false })) {
        e.preventDefault();
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [enableGlobalPaste, handleDataTransferPaste]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const handled = handleDataTransferPaste(e.dataTransfer, { allowHtmlImg: true });
    if (!handled) {
      reportError('Please drop a valid image file (PNG, JPG, WEBP, or GIF).');
    }
  };

  return (
    <div className="space-y-2.5">
      <div>
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>
      </div>

      {/* Action Controls: Upload File + Paste Clipboard + Image URL */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors shrink-0">
          {uploading ? (
            <Loader2 className="w-3.5 h-3.5 text-[#3760F8] animate-spin" />
          ) : (
            <Upload className="w-3.5 h-3.5 text-[#3760F8]" />
          )}
          <span>{uploading ? 'Uploading...' : 'Upload Image'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/*"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
              e.target.value = '';
            }}
            className="hidden"
          />
        </label>

        <button
          type="button"
          disabled={uploading}
          onClick={handleClipboardButtonClick}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#3760F8]/30 bg-[#EEF3FF] hover:bg-[#E0E9FF] text-xs font-semibold text-[#254EDB] cursor-pointer transition-colors shrink-0 disabled:opacity-60"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
          <span>Paste Image</span>
        </button>

        <div className="flex-1 min-w-[200px]">
          <Input
            placeholder="Or paste image URL / Ctrl+V image..."
            value={value}
            onChange={(e) => {
              setPasteHint(null);
              reportError(null);
              onChange(e.target.value);
            }}
            onPaste={handleUrlInputPaste}
          />
        </div>
      </div>

      {/* Dedicated Ctrl+V Paste & Drag-Drop Zone */}
      <div
        ref={pasteBoxRef}
        tabIndex={0}
        role="button"
        aria-label="Paste image from clipboard or drag and drop image file"
        onPaste={handlePasteZonePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => pasteBoxRef.current?.focus()}
        className={`rounded-[8px] border-2 border-dashed px-3.5 py-2.5 text-center transition-all cursor-pointer outline-none focus:ring-2 focus:ring-[#3760F8]/30 ${
          dragOver
            ? 'border-[#3760F8] bg-[#EEF3FF] text-[#254EDB]'
            : 'border-slate-200 bg-white/80 hover:border-slate-300 focus:border-[#3760F8] text-slate-600'
        }`}
      >
        <div className="flex items-center justify-center gap-2 text-[11px] font-medium">
          <ImageIcon className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
          <span>
            {uploading
              ? 'Processing and uploading pasted image...'
              : 'Click here & press Ctrl+V (Cmd+V) to paste a copied screenshot, or drag & drop an image'}
          </span>
        </div>
      </div>

      {pasteHint && (
        <p className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
          {pasteHint}
        </p>
      )}
      {localError && (
        <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
          {localError}
        </p>
      )}

      {value && (
        <div className="relative bg-white border border-slate-200 rounded-[8px] p-2 flex items-center justify-center">
          <img
            src={resolveMediaUrl(value)}
            alt="Prompt preview"
            className="max-h-48 rounded-lg object-contain bg-white"
          />
          <button
            type="button"
            onClick={() => onChange('')}
            className="absolute top-2 right-2 p-1 rounded-lg bg-white/95 border border-slate-200 text-slate-600 hover:text-rose-600 shadow-xs cursor-pointer"
            title="Remove image"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
